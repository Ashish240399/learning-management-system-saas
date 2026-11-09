import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/loading";
import { InstitutionDetail } from "@/components/platform/institution-detail";

export default function InstitutionDetailPage({ params }: PageProps<"/platform/institutions/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InstitutionDetail params={params} />
    </Suspense>
  );
}
