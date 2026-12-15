import { z } from "zod";
import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import { sessionSchema } from "@/modules/sessions/domain/schema";
import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import { tradeBaseSchema } from "@/modules/trades/domain/validation";
import type { AttachmentStage, Trade } from "@/modules/trades/domain/types";

export const BACKUP_APP = "backtest-journal";
export const BACKUP_VERSION = 1;

export interface AttachmentExport {
  id: string;
  tradeId: string;
  mimeType: string;
  caption?: string;
  stage?: AttachmentStage;
  dataBase64: string;
  createdAt?: string;
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  sessions: BacktestSession[];
  trades: Trade[];
  customInstruments: InstrumentSpec[];
  settings: AppSettings | null;
  attachments: AttachmentExport[];
}

const instrumentSchema = z.object({
  symbol: z.string().min(1),
  name: z.string(),
  exchange: z.string(),
  category: z.enum(["equity-index", "energy", "metals", "rates", "fx", "ags", "crypto", "other"]),
  tickSize: z.number().positive(),
  tickValue: z.number().positive(),
  isMicro: z.boolean(),
  defaultCommissionRT: z.number().nonnegative(),
  isCustom: z.boolean(),
  family: z.string().optional(),
});

const settingsSchema = z.object({
  id: z.literal("app"),
  currencyLabel: z.string(),
  timezoneLabel: z.string(),
  aggregateStartingBalance: z.number().positive(),
  commissionOverrides: z.record(z.string(), z.number()),
});

const attachmentSchema = z.object({
  id: z.string().min(1),
  tradeId: z.string().min(1),
  mimeType: z.string(),
  caption: z.string().optional(),
  stage: z.enum(["entry", "result"]).optional(),
  dataBase64: z.string(),
  createdAt: z.string().optional(),
});

export const backupSchema = z.object({
  app: z.literal(BACKUP_APP),
  version: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.string(),
  sessions: z.array(sessionSchema),
  trades: z.array(tradeBaseSchema),
  customInstruments: z.array(instrumentSchema),
  settings: settingsSchema.nullable(),
  attachments: z.array(attachmentSchema),
});

export function buildBackup(input: Omit<BackupFile, "app" | "version">): BackupFile {
  return { app: BACKUP_APP, version: BACKUP_VERSION, ...input };
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup);
}

export type ParseBackupResult = { ok: true; backup: BackupFile } | { ok: false; error: string };

export function parseBackup(text: string): ParseBackupResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }
  if (typeof json === "object" && json !== null && (json as { app?: unknown }).app !== BACKUP_APP) {
    return { ok: false, error: `Not a ${BACKUP_APP} backup file.` };
  }
  const r = backupSchema.safeParse(json);
  if (!r.success) {
    const issue = r.error.issues[0];
    return { ok: false, error: `Invalid backup: ${issue.path.join(".") || "root"} - ${issue.message}` };
  }
  return { ok: true, backup: r.data as BackupFile };
}

export interface ExistingIds {
  sessionIds: ReadonlySet<string>;
  tradeIds: ReadonlySet<string>;
  attachmentIds: ReadonlySet<string>;
  instrumentSymbols: ReadonlySet<string>;
}

export interface MergePlan {
  sessions: BacktestSession[];
  trades: Trade[];
  attachments: AttachmentExport[];
  customInstruments: InstrumentSpec[];
  skipped: { sessions: number; trades: number; attachments: number; customInstruments: number };
}

/** Merge mode: add only records whose ids do not exist yet. Trades of skipped sessions are still added when their session exists. */
export function planMerge(existing: ExistingIds, backup: BackupFile): MergePlan {
  const sessions = backup.sessions.filter((s) => !existing.sessionIds.has(s.id));
  const knownSessions = new Set([...existing.sessionIds, ...sessions.map((s) => s.id)]);
  const trades = backup.trades.filter((t) => !existing.tradeIds.has(t.id) && knownSessions.has(t.sessionId));
  const tradeIds = new Set([...existing.tradeIds, ...trades.map((t) => t.id)]);
  const attachments = backup.attachments.filter((a) => !existing.attachmentIds.has(a.id) && tradeIds.has(a.tradeId));
  const customInstruments = backup.customInstruments.filter((i) => !existing.instrumentSymbols.has(i.symbol));
  return {
    sessions,
    trades,
    attachments,
    customInstruments,
    skipped: {
      sessions: backup.sessions.length - sessions.length,
      trades: backup.trades.length - trades.length,
      attachments: backup.attachments.length - attachments.length,
      customInstruments: backup.customInstruments.length - customInstruments.length,
    },
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
