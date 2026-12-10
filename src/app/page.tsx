import { Suspense } from "react";
import { PageSkeleton } from "@/shared/ui/primitives";
import { DashboardView } from "@/modules/dashboard/ui/dashboard-view";

export default function HomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardView />
    </Suspense>
  );
}
