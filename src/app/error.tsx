"use client";

import * as React from "react";
import { LayoutDashboard, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/controls";
import { classifyError } from "@/shared/lib/classify-error";
import { TechnicalDetails } from "@/shared/ui/failure-dialog";
import { LinkButton } from "@/shared/ui/link-button";

/**
 * Route error boundary: an error thrown while rendering a page lands here instead of a blank screen.
 * It sits inside the app shell, so the navigation stays usable. Next.js 16 passes `retry` (re-fetches and re-renders
 * the segment); `reset` only clears the error state.
 */
export default function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  const classified = React.useMemo(() => classifyError(error, { action: "showing this page" }), [error]);
  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <Card role="alert" className="mx-auto mt-8 flex max-w-xl flex-col gap-4 p-6">
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div>
          <h1 className="text-lg font-semibold">This page hit a problem</h1>
          <p className="mt-1 text-sm text-muted-foreground">{classified.message}</p>
          {classified.detail && <p className="mt-1 text-sm">{classified.detail}</p>}
          <p className="mt-2 text-sm text-muted-foreground">{classified.advice}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => retry()}>
          <RotateCcw data-icon="inline-start" />
          Try again
        </Button>
        <LinkButton href="/" variant="outline">
          <LayoutDashboard data-icon="inline-start" />
          Go to dashboard
        </LinkButton>
      </div>
      <TechnicalDetails classified={classified} action="showing this page" />
    </Card>
  );
}
