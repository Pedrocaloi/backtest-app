"use client";

import * as React from "react";
import { Database, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/ui/primitives";
import { useFailure } from "@/shared/ui/failure-dialog";
import { LinkButton } from "@/shared/ui/link-button";
import { loadDemoData } from "../infrastructure/data-ops";

export function LoadDemoButton({ variant = "outline" }: { variant?: "outline" | "default" }) {
  const failure = useFailure();
  const [busy, setBusy] = React.useState(false);
  return (
    <Button
      variant={variant}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await failure.guard("loading the demo data", loadDemoData);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Database data-icon="inline-start" />
      {busy ? "Generating..." : "Load demo data"}
    </Button>
  );
}

/** Shown on pages that need closed trades. */
export function NoTradesState({ hasSessions }: { hasSessions: boolean }) {
  return (
    <EmptyState
      icon={<Database className="size-8" aria-hidden="true" />}
      title={hasSessions ? "No closed trades yet" : "Nothing to analyze yet"}
      description={
        hasSessions
          ? "Log a trade with at least one exit leg and it will show up here. Or load demo data to explore every screen with ~330 realistic synthetic trades."
          : "Create a session and start logging trades, or load demo data to explore every screen with ~330 realistic synthetic trades."
      }
      actions={
        <>
          <LinkButton href="/sessions/new">
            <Plus data-icon="inline-start" />
            Create session
          </LinkButton>
          <LoadDemoButton />
        </>
      }
    />
  );
}
