"use client";

import { useParams } from "next/navigation";
import { TradeFormPage } from "@/modules/trades/ui/trade-form";

export default function NewTradePage() {
  const { id } = useParams<{ id: string }>();
  return <TradeFormPage sessionId={id} />;
}
