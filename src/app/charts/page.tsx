"use client";

import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { DataScopeBar } from "@/modules/data-scope/ui/data-scope-bar";
import { ChartsView } from "@/modules/charts/ui/charts-view";
import { useUrlFilters } from "@/modules/analytics/ui/filter-bar";

function Content() {
  const [filters, setFilters] = useUrlFilters();
  return <ChartsView filters={filters} onChange={setFilters} />;
}

export default function ChartsPage() {
  return (
    <div>
      <PageHeader title="Charts" description="Twenty charts, each with a table view. Filters live in the URL." />
      <DataScopeBar />
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}
