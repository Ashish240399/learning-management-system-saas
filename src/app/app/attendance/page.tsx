import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/loading";
import { AttendanceModule } from "@/components/workspace/attendance-module";

// Rendered client-side after the browser session loads (demo auth lives in localStorage).
export const instant = false;

export default function AttendancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AttendanceModule />
    </Suspense>
  );
}
