import { Badge } from "@/components/ui/badge";

const TONES: Record<string, "default" | "secondary" | "destructive" | "success" | "warning" | "outline"> = {
  active: "success", paid: "success", present: "success", published: "success", graded: "success", completed: "success", enrolled: "success", returned: "success",
  trial: "warning", partial: "warning", late: "warning", in_progress: "warning", submitted: "warning", scheduled: "secondary", offered: "warning", assessment: "secondary",
  suspended: "destructive", overdue: "destructive", absent: "destructive", rejected: "destructive", closed: "secondary", inactive: "secondary",
  unpaid: "outline", draft: "outline", pending: "outline", excused: "secondary", enquiry: "outline", applied: "secondary",
};

export function humanize(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant={TONES[status] ?? "secondary"} className={className}>
      {humanize(status)}
    </Badge>
  );
}
