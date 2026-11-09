"use client";

import { Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { MODULE_UI } from "@/config/module-ui";
import { ModuleCatalog } from "@/core/modules/catalog";
import type { ModuleId, PlanId } from "@/core/domain/types";
import { cn } from "@/lib/utils";

/** Grouped module toggles with plan locks and dependency hints. */
export function ModulePicker({ plan, value, onToggle, disabled }: { plan: PlanId; value: ModuleId[]; onToggle: (id: ModuleId, on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="space-y-5">
      {ModuleCatalog.byCategory().map((g) => (
        <div key={g.category}>
          <p className="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wider">{g.label}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {g.modules.map((m) => {
              const ui = MODULE_UI[m.id];
              const on = value.includes(m.id);
              const included = ModuleCatalog.planIncludes(plan, m.id);
              const locked = m.core || !included;
              const requiredBy = ModuleCatalog.dependents(m.id, value);
              return (
                <label
                  key={m.id}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border p-3 transition-colors",
                    on ? "border-primary/40 bg-primary/5" : "bg-card",
                    !included && "opacity-60",
                    !locked && !disabled && "cursor-pointer",
                  )}
                >
                  <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-md", ui.color)}>
                    <ui.icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      {m.name}
                      {m.core && <Badge variant="secondary">Core</Badge>}
                      {!included && (
                        <Badge variant="outline" className="capitalize">
                          <Lock /> {m.minPlan}
                        </Badge>
                      )}
                    </span>
                    <span className="text-muted-foreground block text-xs">{m.tagline}</span>
                    {m.requires?.length ? (
                      <span className="text-muted-foreground mt-1 block text-[11px]">Needs {m.requires.map((r) => ModuleCatalog.get(r)?.name).join(", ")}</span>
                    ) : null}
                    {on && requiredBy.length > 0 && (
                      <span className="mt-1 block text-[11px] text-amber-600 dark:text-amber-400">Required by {requiredBy.map((r) => ModuleCatalog.get(r)?.name).join(", ")}</span>
                    )}
                  </span>
                  <Switch checked={on} disabled={locked || disabled} onCheckedChange={(v) => onToggle(m.id, v)} />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
