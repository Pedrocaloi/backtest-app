"use client";

import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { DataScopeBar } from "@/modules/data-scope/ui/data-scope-bar";
import { GalleryView } from "@/modules/gallery/ui/gallery-view";
import { useUrlFilters } from "@/modules/analytics/ui/filter-bar";

function Content() {
  const [filters, setFilters] = useUrlFilters();
  return <GalleryView filters={filters} onChange={setFilters} />;
}

export default function GalleryPage() {
  return (
    <div>
      <PageHeader title="Gallery" description="Review trades visually: screenshot or price ladder per trade. Same filters and P&L basis as Analytics, kept in the URL." />
      <DataScopeBar />
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}
