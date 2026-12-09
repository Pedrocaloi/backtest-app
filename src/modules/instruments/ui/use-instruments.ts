"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db } from "@/shared/db/db";
import { useSettings } from "@/modules/sessions/infrastructure/sessions.repo";
import { resolveInstruments, type InstrumentSpec } from "../domain/instruments";

/** Presets + custom instruments with commission overrides applied. undefined while loading. */
export function useInstruments(): InstrumentSpec[] | undefined {
  const custom = useLiveQuery(() => db.instruments.toArray(), []);
  const settings = useSettings();
  return useMemo(
    () => (custom && settings ? resolveInstruments(custom, settings.commissionOverrides) : undefined),
    [custom, settings],
  );
}

export function useCustomInstruments(): InstrumentSpec[] | undefined {
  return useLiveQuery(() => db.instruments.toArray(), []);
}

export async function saveCustomInstrument(spec: InstrumentSpec): Promise<void> {
  await db.instruments.put({ ...spec, isCustom: true });
}

export async function deleteCustomInstrument(symbol: string): Promise<void> {
  await db.instruments.delete(symbol);
}
