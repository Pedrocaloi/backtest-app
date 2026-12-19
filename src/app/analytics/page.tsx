"use client";

import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { DataScopeBar } from "@/modules/data-scope/ui/data-scope-bar";
import { AnalyticsView } from "@/modules/analytics/ui/analytics-view";
import { useUrlFilters } from "@/modules/analytics/ui/filter-bar";

function Content() {
  const [filters, setFilters] = useUrlFilters();
  return <AnalyticsView filters={filters} onChange={setFilters} />;
}

export default function AnalyticsPage() {
  return (
    <div>
      <PageHeader title="Analytics" description="Metrics, breakdowns, simulations and prop evaluation across closed trades. Filters live in the URL, so you can bookmark a view." />
      <DataScopeBar />
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}
