"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { PageSkeleton } from "@/shared/ui/primitives";
import { TradeFormPage } from "@/modules/trades/ui/trade-form";

function EditTrade() {
  const { id } = useParams<{ id: string }>();
  const close = useSearchParams().get("close") === "1";
  return <TradeFormPage tradeId={id} close={close} />;
}

export default function EditTradePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <EditTrade />
    </Suspense>
  );
}
