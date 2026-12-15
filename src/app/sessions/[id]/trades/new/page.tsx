"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { PageSkeleton } from "@/shared/ui/primitives";
import { TradeFormPage } from "@/modules/trades/ui/trade-form";

function NewTrade() {
  const { id } = useParams<{ id: string }>();
  const mode = useSearchParams().get("mode");
  return <TradeFormPage sessionId={id} initialMode={mode === "quick" ? "quick" : undefined} />;
}

export default function NewTradePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <NewTrade />
    </Suspense>
  );
}
