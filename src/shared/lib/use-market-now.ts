"use client";

import * as React from "react";
import { marketTimeNow } from "@/modules/trades/domain/market-time";

/** Now as a naive exchange-local time, refreshed on an interval so "time open" labels keep ticking. */
export function useMarketNow(intervalMs = 30_000): string {
  const [now, setNow] = React.useState(() => marketTimeNow());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(marketTimeNow()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The current instant as a Date, refreshed every minute by default (time-zone hints and clocks compare it with New York time). */
export function useNowDate(intervalMs = 60_000): Date {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The current instant as an ISO UTC string, refreshed on an interval (for grace-window checks in the UI). */
export function useNowIso(intervalMs = 15_000): string {
  const [now, setNow] = React.useState(() => new Date().toISOString());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date().toISOString()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
