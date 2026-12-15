"use client";

import * as React from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { classifyError } from "@/shared/lib/classify-error";
import { TechnicalDetails } from "@/shared/ui/failure-dialog";
import "./globals.css";

/**
 * Last-resort boundary: it replaces the root layout when the layout itself fails, so it brings its own <html>,
 * <body> and styles. next-themes is not running here, so the stored theme is applied by hand (dark by default,
 * like the app). A plain <a> is used for the dashboard link because the router may be the thing that broke.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const classified = React.useMemo(() => classifyError(error, { action: "loading the app" }), [error]);
  React.useEffect(() => {
    console.error(error);
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("theme");
    } catch {
      // Storage can be blocked; fall through to the default theme.
    }
    const light = stored === "light" || (stored === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
    document.documentElement.classList.toggle("dark", !light);
  }, [error]);

  return (
    <html lang="en" className="dark h-full antialiased">
      <head>
        <title>Trading Journal: something went wrong</title>
      </head>
      <body className="min-h-full bg-background text-foreground">
        <main role="alert" className="mx-auto flex max-w-xl flex-col gap-4 p-6 pt-16">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-semibold">The app hit a problem</h1>
              <p className="mt-1 text-sm text-muted-foreground">{classified.message}</p>
              {classified.detail && <p className="mt-1 text-sm">{classified.detail}</p>}
              <p className="mt-2 text-sm text-muted-foreground">Your data stays in this browser. {classified.advice}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => retry()}>
              <RotateCcw data-icon="inline-start" />
              Try again
            </Button>
            {/* A full page load on purpose: it resets whatever broke, which a client-side <Link> would not. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className={cn(buttonVariants({ variant: "outline" }))}>
              Go to dashboard
            </a>
          </div>
          <TechnicalDetails classified={classified} action="loading the app" />
        </main>
      </body>
    </html>
  );
}
