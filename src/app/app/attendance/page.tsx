import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/loading";
import { AttendanceModule } from "@/components/workspace/attendance-module";

export default function AttendancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AttendanceModule />
    </Suspense>
  );
}
