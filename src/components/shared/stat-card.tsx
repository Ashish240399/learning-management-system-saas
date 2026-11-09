import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({ label, value, hint, icon: Icon, tone = "text-primary bg-primary/10", className }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: LucideIcon; tone?: string; className?: string;
}) {
  return (
    <Card className={cn("gap-0 p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground line-clamp-2 text-xs leading-snug font-medium sm:text-sm">{label}</p>
          <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
        </div>
        {Icon && (
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone)}>
            <Icon className="size-4.5" />
          </span>
        )}
      </div>
      {hint && <p className="text-muted-foreground mt-2 text-xs">{hint}</p>}
    </Card>
  );
}
