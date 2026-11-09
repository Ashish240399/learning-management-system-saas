"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

export type FieldType = "text" | "email" | "password" | "number" | "date" | "textarea" | "select" | "switch" | "tags" | "lines";

export interface FieldConfig {
  name: string;
  label: string;
  type?: FieldType;
  placeholder?: string;
  required?: boolean;
  /** `disabled` options stay visible with their `hint` explaining why. */
  options?: { value: string; label: string; disabled?: boolean; hint?: string }[];
  /** Span both columns on ≥ sm. */
  full?: boolean;
  hint?: string;
  min?: number;
  max?: number;
  hidden?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FormValues = Record<string, any>;

const NONE = "__none";

function toDraft(fields: FieldConfig[], initial: FormValues) {
  const draft: Record<string, string | boolean> = {};
  for (const f of fields) {
    const v = initial[f.name];
    if (f.type === "switch") draft[f.name] = Boolean(v);
    else if (f.type === "tags") draft[f.name] = Array.isArray(v) ? v.join(", ") : (v ?? "");
    else if (f.type === "lines") draft[f.name] = Array.isArray(v) ? v.join("\n") : (v ?? "");
    else draft[f.name] = v === undefined || v === null ? "" : String(v);
  }
  return draft;
}

function fromDraft(fields: FieldConfig[], draft: Record<string, string | boolean>): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = draft[f.name];
    if (f.type === "switch") out[f.name] = Boolean(v);
    else if (f.type === "number") out[f.name] = v === "" ? undefined : Number(v);
    else if (f.type === "tags") out[f.name] = String(v).split(",").map((s) => s.trim()).filter(Boolean);
    else if (f.type === "lines") out[f.name] = String(v).split("\n").map((s) => s.trim()).filter(Boolean);
    else if (f.type === "select") out[f.name] = v === NONE || v === "" ? undefined : v;
    else out[f.name] = typeof v === "string" ? v.trim() || undefined : v;
  }
  return out;
}

/**
 * Generic, config-driven form dialog used by most module CRUD screens.
 * `onSubmit` should return `false` to keep the dialog open (e.g. on error).
 */
export function FormDialog({ title, description, fields, initial = {}, trigger, open: openProp, onOpenChange, submitLabel = "Save", onSubmit, wide }: {
  title: string;
  description?: string;
  fields: FieldConfig[];
  initial?: FormValues;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  submitLabel?: string;
  onSubmit: (values: FormValues) => Promise<boolean | void> | boolean | void;
  wide?: boolean;
}) {
  const [innerOpen, setInnerOpen] = React.useState(false);
  const open = openProp ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const [draft, setDraft] = React.useState(() => toDraft(fields, initial));
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  // Reset the draft whenever the dialog opens or receives new initial values
  // (state adjustment during render — no effect needed).
  const initialKey = JSON.stringify(initial);
  const resetKey = open ? initialKey : null;
  const [lastReset, setLastReset] = React.useState<string | null>(null);
  if (resetKey !== lastReset) {
    setLastReset(resetKey);
    if (resetKey !== null) {
      setDraft(toDraft(fields, initial));
      setErrors({});
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: Record<string, string> = {};
    for (const f of fields) if (f.required && !f.hidden && (draft[f.name] === "" || draft[f.name] === NONE)) missing[f.name] = `${f.label} is required`;
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    try {
      const result = await onSubmit(fromDraft(fields, draft));
      if (result !== false) setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const set = (name: string, value: string | boolean) => setDraft((d) => ({ ...d, [name]: value }));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className={cn(wide && "sm:max-w-2xl")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.filter((f) => !f.hidden).map((f) => {
              const id = `fld-${f.name}`;
              const value = draft[f.name];
              const invalid = !!errors[f.name];
              return (
                <div key={f.name} className={cn("grid gap-1.5", (f.full || f.type === "textarea" || f.type === "lines") && "sm:col-span-2")}>
                  {f.type === "switch" ? (
                    <label htmlFor={id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5">
                      <span className="text-sm font-medium">{f.label}</span>
                      <Switch id={id} checked={Boolean(value)} onCheckedChange={(v) => set(f.name, v)} />
                    </label>
                  ) : (
                    <>
                      <Label htmlFor={id}>
                        {f.label}
                        {f.required && <span className="text-destructive">*</span>}
                      </Label>
                      {f.type === "textarea" || f.type === "lines" ? (
                        <Textarea id={id} rows={f.type === "lines" ? 4 : 3} placeholder={f.placeholder} value={String(value)} onChange={(e) => set(f.name, e.target.value)} aria-invalid={invalid} />
                      ) : f.type === "select" ? (
                        <Select value={String(value) || NONE} onValueChange={(v) => set(f.name, v)}>
                          <SelectTrigger id={id} aria-invalid={invalid}>
                            <SelectValue placeholder={f.placeholder ?? "Select…"} />
                          </SelectTrigger>
                          <SelectContent>
                            {!f.required && <SelectItem value={NONE}>{f.placeholder ?? "None"}</SelectItem>}
                            {f.required && <SelectItem value={NONE} disabled>{f.placeholder ?? "Select…"}</SelectItem>}
                            {f.options?.map((o) => (
                              <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                                {o.hint ? (
                                  <span className="flex flex-col">
                                    <span>{o.label}</span>
                                    <span className={cn("text-xs", o.disabled ? "text-destructive" : "text-muted-foreground")}>{o.hint}</span>
                                  </span>
                                ) : (
                                  o.label
                                )}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          id={id}
                          type={f.type === "tags" ? "text" : (f.type ?? "text")}
                          inputMode={f.type === "number" ? "decimal" : undefined}
                          min={f.min}
                          max={f.max}
                          placeholder={f.placeholder}
                          value={String(value)}
                          onChange={(e) => set(f.name, e.target.value)}
                          aria-invalid={invalid}
                        />
                      )}
                    </>
                  )}
                  {errors[f.name] ? <p className="text-destructive text-xs">{errors[f.name]}</p> : f.hint ? <p className="text-muted-foreground text-xs">{f.hint}</p> : null}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
