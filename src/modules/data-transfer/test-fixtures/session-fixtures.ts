import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import { makeSession, makeTrade } from "@/test/fixtures";
import type { BuildSessionFileInput, ExportAttachment } from "../domain/session-file";

/**
 * Synthetic data for the session file tests. Deterministic on purpose: the committed RAR fixtures in this folder
 * (session-flat.rar, session-in-folder.rar) were made from `fixtureInput()` with WinRAR, so a test can rebuild the
 * input and compare it with what the reader finds in the archive:
 *
 *   Rar.exe a -r -idq session-flat.rar data.json images            (content at the top level)
 *   Rar.exe a -r -idq session-in-folder.rar gold-export             (data.json and images inside a folder)
 */

export const FIXTURE_EXPORTED_AT = "2025-03-15T12:00:00.000Z";
const T0 = "2025-03-01T10:00:00.000Z";

/** Same bytes every time (a small linear congruential generator), so image content can be compared exactly. */
export function pseudoBytes(seed: number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < length; i += 1) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

export const CUSTOM_USED: InstrumentSpec = {
  symbol: "XYZ",
  name: "Test future",
  exchange: "TEST",
  category: "other",
  tickSize: 0.5,
  tickValue: 5,
  isMicro: false,
  defaultCommissionRT: 2,
  isCustom: true,
};

export const CUSTOM_UNUSED: InstrumentSpec = { ...CUSTOM_USED, symbol: "UNUSED", name: "Not used by these sessions" };

/** Two sessions (one with accents and symbols in its name), three trades and four screenshots of different types. */
export function fixtureInput(): BuildSessionFileInput {
  const s1 = makeSession({ id: "session-1", name: "Café ES breakout #1 (v2.0)", strategyName: "ORB", createdAt: T0, updatedAt: T0 });
  const s2 = makeSession({ id: "session-2", name: "Gold London/NY — forward (sim)", strategyName: "OB", instruments: ["XYZ"], defaultSymbol: "XYZ", createdAt: T0, updatedAt: T0 });
  const trades = [
    makeTrade({ id: "trade-1", sessionId: s1.id, tradeNumber: 1, createdAt: T0, updatedAt: T0, exits: [{ price: 5005, contracts: 1 }] }),
    makeTrade({ id: "trade-2", sessionId: s1.id, tradeNumber: 2, createdAt: T0, updatedAt: "2025-03-02T10:00:00.000Z" }),
    makeTrade({ id: "trade-3", sessionId: s2.id, tradeNumber: 1, symbol: "XYZ", instrumentSnapshot: { tickSize: 0.5, tickValue: 5 }, createdAt: T0, updatedAt: T0 }),
  ];
  const attachments: ExportAttachment[] = [
    { id: "AbC-123-entry", tradeId: "trade-1", mimeType: "image/png", stage: "entry", caption: "Entry, 5m chart", createdAt: T0, bytes: pseudoBytes(1, 900) },
    { id: "AbC-123-result", tradeId: "trade-1", mimeType: "image/png", stage: "result", createdAt: "2025-03-01T10:05:00.000Z", updatedAt: "2025-03-02T08:00:00.000Z", bytes: pseudoBytes(2, 1400) },
    { id: "jpg-without-stage", tradeId: "trade-2", mimeType: "image/jpeg", caption: "", createdAt: T0, bytes: pseudoBytes(3, 700) },
    { id: "webp-gold", tradeId: "trade-3", mimeType: "image/webp", stage: "entry", createdAt: T0, bytes: pseudoBytes(4, 1100) },
  ];
  return {
    sessions: [s1, s2],
    trades,
    attachments,
    customInstruments: [CUSTOM_USED, CUSTOM_UNUSED],
    exportedAt: FIXTURE_EXPORTED_AT,
  };
}
