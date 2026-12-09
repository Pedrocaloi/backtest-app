"use client";

import { useParams } from "next/navigation";
import { TradeDetail } from "@/modules/trades/ui/trade-detail";

export default function TradePage() {
  const { id } = useParams<{ id: string }>();
  return <TradeDetail tradeId={id} />;
}
