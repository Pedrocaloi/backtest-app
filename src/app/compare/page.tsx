"use client";

import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { DataScopeBar } from "@/modules/data-scope/ui/data-scope-bar";
import { CompareView } from "@/modules/compare/ui/compare-view";

export default function ComparePage() {
  return (
    <div>
      <PageHeader title="Compare" description="Does the forward test match the backtested edge? Strategies pair up by name: use the same strategy name in both sessions." />
      <DataScopeBar />
      <Suspense fallback={<PageSkeleton />}>
        <CompareView />
      </Suspense>
    </div>
  );
}
