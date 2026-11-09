import { GraduationCap } from "lucide-react";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";

export function BrandMark({ className, showName = true }: { className?: string; showName?: boolean }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold", className)}>
      <span className="bg-primary text-primary-foreground grid size-8 place-items-center rounded-lg shadow-sm">
        <GraduationCap className="size-4.5" />
      </span>
      {showName && <span className="text-base tracking-tight">{BRAND.name}</span>}
    </span>
  );
}

export function InstitutionMark({ name, color, className }: { name: string; color: string; className?: string }) {
  const letters = name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold text-white shadow-sm", className)} style={{ backgroundColor: color }}>
      {letters}
    </span>
  );
}
