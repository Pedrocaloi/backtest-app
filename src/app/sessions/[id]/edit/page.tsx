"use client";

import { useParams } from "next/navigation";
import { SessionFormPage } from "@/modules/sessions/ui/session-form";

export default function EditSessionPage() {
  const { id } = useParams<{ id: string }>();
  return <SessionFormPage sessionId={id} />;
}
