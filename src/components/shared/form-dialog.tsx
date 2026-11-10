"use client";

import * as React from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

export type FieldType = "text" | "email" | "password" | "number" | "date" | "textarea" | "select" | "multiselect" | "switch" | "tags" | "lines";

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
  maxSelections?: number;
  hidden?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FormValues = Record<string, any>;

const NONE = "__none";

function toDraft(fields: FieldConfig[], initial: FormValues) {
  const draft: Record<string, string | boolean | string[]> = {};
  for (const f of fields) {
    const v = initial[f.name];
    if (f.type === "switch") draft[f.name] = Boolean(v);
    else if (f.type === "multiselect") draft[f.name] = Array.isArray(v) ? v.map(String) : [];
    else if (f.type === "tags") draft[f.name] = Array.isArray(v) ? v.join(", ") : (v ?? "");
    else if (f.type === "lines") draft[f.name] = Array.isArray(v) ? v.join("\n") : (v ?? "");
    else draft[f.name] = v === undefined || v === null ? "" : String(v);
  }
  return draft;
}

function fromDraft(fields: FieldConfig[], draft: Record<string, string | boolean | string[]>): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = draft[f.name];
    if (f.type === "switch") out[f.name] = Boolean(v);
    else if (f.type === "multiselect") out[f.name] = Array.isArray(v) ? v : [];
    else if (f.type === "number") out[f.name] = v === "" ? undefined : Number(v);
    else if (f.type === "tags") out[f.name] = String(v).split(",").map((s) => s.trim()).filter(Boolean);
    else if (f.type === "lines") out[f.name] = String(v).split("\n").map((s) => s.trim()).filter(Boolean);
    else if (f.type === "select") out[f.name] = v === NONE || v === "" ? undefined : v;
    else if (f.type === "password") out[f.name] = typeof v === "string" ? v : "";
    else out[f.name] = typeof v === "string" ? v.trim() || undefined : v;
  }
  return out;
}

/**
 * Generic, config-driven form drawer used by most module CRUD screens.
 * `onSubmit` should return `false` to keep the drawer open (e.g. on error).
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
  const [optionSearch, setOptionSearch] = React.useState<Record<string, string>>({});

  // Reset the draft whenever the drawer opens or receives new initial values
  // (state adjustment during render — no effect needed).
  const initialKey = JSON.stringify(initial);
  const resetKey = open ? initialKey : null;
  const [lastReset, setLastReset] = React.useState<string | null>(null);
  if (resetKey !== lastReset) {
    setLastReset(resetKey);
    if (resetKey !== null) {
      setDraft(toDraft(fields, initial));
      setErrors({});
      setOptionSearch({});
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: Record<string, string> = {};
    for (const f of fields) {
      const value = draft[f.name];
      const empty = Array.isArray(value) ? value.length === 0 : value === "" || value === NONE;
      if (f.required && !f.hidden && empty) missing[f.name] = `${f.label} is required`;
      if (f.maxSelections && Array.isArray(value) && value.length > f.maxSelections) missing[f.name] = `Select no more than ${f.maxSelections}`;
    }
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

  const set = (name: string, value: string | boolean | string[]) => setDraft((d) => ({ ...d, [name]: value }));

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent className={cn("w-full max-w-xl gap-0 overflow-hidden rounded-none border-y-0 border-r-0 p-0 sm:max-w-xl", wide && "sm:max-w-2xl")}>
        <SheetHeader className="shrink-0 border-b p-6 pr-14 text-left">
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-6 sm:grid-cols-2">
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
                      <Label id={`${id}-label`} htmlFor={f.type === "multiselect" ? `${id}-search` : id}>
                        {f.label}
                        {f.required && <span className="text-destructive">*</span>}
                      </Label>
                      {f.type === "multiselect" ? (() => {
                        const selected = Array.isArray(value) ? value : [];
                        const query = optionSearch[f.name] ?? "";
                        const options = (f.options ?? []).filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
                        const maxReached = f.maxSelections !== undefined && selected.length >= f.maxSelections;
                        return (
                          <div className={cn("rounded-md border p-2", invalid && "border-destructive")}>
                            <Input
                              id={`${id}-search`}
                              type="search"
                              placeholder={f.placeholder ?? "Search options"}
                              value={query}
                              onChange={(e) => setOptionSearch((current) => ({ ...current, [f.name]: e.target.value }))}
                              aria-label={`Search ${f.label.toLowerCase()}`}
                            />
                            <div role="group" aria-labelledby={`${id}-label`} aria-invalid={invalid} className="mt-2 max-h-40 overflow-y-auto">
                              {options.length ? options.map((option) => {
                                const checked = selected.includes(option.value);
                                const disabled = option.disabled || (!checked && maxReached);
                                return (
                                  <label key={option.value} className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm", disabled && "cursor-not-allowed opacity-50")}>
                                    <Checkbox
                                      checked={checked}
                                      disabled={disabled}
                                      onCheckedChange={(next) => set(f.name, next ? [...selected, option.value] : selected.filter((item) => item !== option.value))}
                                    />
                                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                                  </label>
                                );
                              }) : <p className="px-2 py-3 text-sm text-muted-foreground">No matching options.</p>}
                            </div>
                            <p className="px-2 pt-1 text-xs text-muted-foreground">
                              {selected.length} selected{f.maxSelections ? ` · Up to ${f.maxSelections}` : ""}
                            </p>
                          </div>
                        );
                      })() : f.type === "textarea" || f.type === "lines" ? (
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
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t p-4 sm:flex-row sm:justify-end sm:p-6">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
