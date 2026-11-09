import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/loading";
import { InstitutionDetail } from "@/components/platform/institution-detail";

// Rendered client-side after the browser session loads (demo auth lives in localStorage).
export const instant = false;

export default function InstitutionDetailPage({ params }: PageProps<"/platform/institutions/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InstitutionDetail params={params} />
    </Suspense>
  );
}
