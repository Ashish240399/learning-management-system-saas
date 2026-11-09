import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn, initials } from "@/lib/utils";

const PALETTE = ["bg-indigo-500/15 text-indigo-600", "bg-emerald-500/15 text-emerald-600", "bg-amber-500/15 text-amber-700", "bg-pink-500/15 text-pink-600", "bg-sky-500/15 text-sky-600", "bg-violet-500/15 text-violet-600"];

export function UserAvatar({ name, className }: { name: string; className?: string }) {
  const hash = [...name].reduce((h, c) => h + c.charCodeAt(0), 0);
  return (
    <Avatar className={className}>
      <AvatarFallback className={cn(PALETTE[hash % PALETTE.length], "dark:text-foreground")}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

export function PersonCell({ name, sub }: { name: string; sub?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <UserAvatar name={name} />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{name}</p>
        {sub && <p className="text-muted-foreground truncate text-xs">{sub}</p>}
      </div>
    </div>
  );
}
