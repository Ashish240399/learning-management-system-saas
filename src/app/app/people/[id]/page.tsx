import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/loading";
import { StudentDetails } from "./view";

// Rendered client-side after the browser session loads (demo auth lives in localStorage).
export const instant = false;

export default function StudentDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StudentDetails params={params} />
    </Suspense>
  );
}
