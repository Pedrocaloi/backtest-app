"use client";

import { useParams } from "next/navigation";
import { SessionDetail } from "@/modules/sessions/ui/session-detail";

export default function SessionPage() {
  const { id } = useParams<{ id: string }>();
  return <SessionDetail sessionId={id} />;
}
