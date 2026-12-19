import { z } from "zod";
import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import { sessionSchema } from "@/modules/sessions/domain/schema";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import { tradeBaseSchema } from "@/modules/trades/domain/validation";
import type { AttachmentStage, Trade } from "@/modules/trades/domain/types";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";
import { BACKUP_APP, describeBackupPath, instrumentSchema } from "./backup";

/** Session file (SPEC-v6 section 2): a ZIP with `data.json` and `images/<session-slug>/<trade>-<stage>-<id>.<ext>`. */

export const SESSION_FILE_KIND = "sessions";
export const SESSION_FILE_VERSION = 1;
export const DATA_FILE_NAME = "data.json";

export interface SessionFileAttachment {
  id: string;
  tradeId: string;
  /** Path of the image inside the archive, relative to the folder that holds data.json. */
  file: string;
  mimeType: string;
  caption?: string;
  stage?: AttachmentStage;
  createdAt: string;
  updatedAt?: string;
}

export interface SessionFile {
  app: typeof BACKUP_APP;
  kind: typeof SESSION_FILE_KIND;
  version: number;
  exportedAt: string;
  sessions: BacktestSession[];
  trades: Trade[];
  /** Only the custom instruments these sessions or trades use. */
  customInstruments: InstrumentSpec[];
  attachments: SessionFileAttachment[];
}

const fileAttachmentSchema = z.object({
  id: z.string().min(1),
  tradeId: z.string().min(1),
  file: z.string().min(1),
  mimeType: z.string(),
  caption: z.string().optional(),
  stage: z.enum(["entry", "result"]).optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
});

export const sessionFileSchema = z.object({
  app: z.literal(BACKUP_APP),
  kind: z.literal(SESSION_FILE_KIND),
  version: z.number().int().min(1).max(SESSION_FILE_VERSION),
  exportedAt: z.string(),
  sessions: z.array(sessionSchema),
  trades: z.array(tradeBaseSchema),
  customInstruments: z.array(instrumentSchema),
  attachments: z.array(fileAttachmentSchema),
});

export type ParseSessionFileResult =
  | { ok: true; file: SessionFile }
  | { ok: false; code: "invalid-data" | "newer-version"; problem: string };

/** Parses and validates the text of `data.json`. `problem` is plain English. */
export function parseSessionFile(text: string): ParseSessionFileResult {
  let json: unknown;
  try {
    json = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, code: "invalid-data", problem: "data.json is not valid JSON." };
  }
  const root = typeof json === "object" && json !== null ? (json as { app?: unknown; kind?: unknown; version?: unknown }) : null;
  if (!root || root.app !== BACKUP_APP || root.kind !== SESSION_FILE_KIND) {
    return { ok: false, code: "invalid-data", problem: "data.json does not come from this app's session export." };
  }
  if (typeof root.version === "number" && root.version > SESSION_FILE_VERSION) {
    return {
      ok: false,
      code: "newer-version",
      problem: `The file format is version ${root.version}; this app reads up to version ${SESSION_FILE_VERSION}.`,
    };
  }
  const r = sessionFileSchema.safeParse(json);
  if (!r.success) {
    const issue = r.error.issues[0];
    return { ok: false, code: "invalid-data", problem: `${describeBackupPath(issue.path)}: ${humanizeZodMessage(issue.message)}` };
  }
  return { ok: true, file: r.data as SessionFile };
}

/* -------------------------------------------------------------------------- */
/* Names and paths                                                              */
/* -------------------------------------------------------------------------- */

/** "Gold London/NY — forward (sim)" -> "gold-london-ny-forward-sim". Lowercase ASCII, digits and hyphens only. */
export function slugify(text: string, maxLength = 40): string {
  const slug = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return slug || "session";
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/bmp": "bmp",
};

export function extensionForMime(mimeType: string): string {
  const type = mimeType.toLowerCase().split(";")[0].trim();
  const known = EXTENSIONS[type];
  if (known) return known;
  const sub = type.split("/")[1]?.replace(/[^a-z0-9]/g, "");
  return sub ? sub.slice(0, 8) : "bin";
}

/** Backslashes become slashes and leading "./" or "/" go away. Archives made on Windows use either separator. */
export function normalizeArchivePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "");
}

/** Folder of an archive path, with a trailing slash ("" at the top level). */
export function archiveFolder(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i + 1);
}

/** macOS "resource fork" leftovers that appear when a folder is zipped with Finder. */
export function isJunkEntry(path: string): boolean {
  return path.split("/").some((part) => part === "__MACOSX" || part.startsWith("._"));
}

/** The `data.json` to use: the one closest to the top of the archive, so a re-compressed folder works. null when there is none. */
export function findDataFile(paths: readonly string[]): string | null {
  const candidates = paths
    .map(normalizeArchivePath)
    .filter((p) => !isJunkEntry(p) && !p.endsWith("/") && p.split("/").pop()!.toLowerCase() === DATA_FILE_NAME);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : a > b ? 1 : 0));
  return candidates[0];
}

export function exportFileName(sessions: readonly Pick<BacktestSession, "name">[], date: string): string {
  return sessions.length === 1 ? `${slugify(sessions[0].name)}-${date}.zip` : `sessions-${date}.zip`;
}

/* -------------------------------------------------------------------------- */
/* Building                                                                     */
/* -------------------------------------------------------------------------- */

export interface ExportAttachment {
  id: string;
  tradeId: string;
  mimeType: string;
  caption?: string;
  stage?: AttachmentStage;
  createdAt: string;
  updatedAt?: string;
  bytes: Uint8Array;
}

export interface BuildSessionFileInput {
  sessions: readonly BacktestSession[];
  /** Trades of those sessions. */
  trades: readonly Trade[];
  /** Screenshots of those trades, with their bytes. */
  attachments: readonly ExportAttachment[];
  /** Every custom instrument of the journal; only the ones in use are exported. */
  customInstruments: readonly InstrumentSpec[];
  exportedAt: string;
}

export interface BuiltSessionFile {
  data: SessionFile;
  images: { path: string; bytes: Uint8Array }[];
}

/** Symbols a session or a trade refers to. */
function symbolsInUse(sessions: readonly BacktestSession[], trades: readonly Trade[]): Set<string> {
  const used = new Set<string>();
  for (const s of sessions) {
    for (const symbol of s.instruments) used.add(symbol);
    used.add(s.defaultSymbol);
    if (s.crossTrading?.chartSymbol) used.add(s.crossTrading.chartSymbol);
    if (s.crossTrading?.executionSymbol) used.add(s.crossTrading.executionSymbol);
  }
  for (const t of trades) {
    used.add(t.symbol);
    if (t.chartSymbol) used.add(t.chartSymbol);
  }
  return used;
}

/** Distinct folder per session, even when two sessions share a name. */
function sessionFolders(sessions: readonly BacktestSession[]): Map<string, string> {
  const taken = new Set<string>();
  const folders = new Map<string, string>();
  for (const s of sessions) {
    const base = slugify(s.name);
    let slug = base;
    for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
    taken.add(slug);
    folders.set(s.id, slug);
  }
  return folders;
}

function shortId(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "img";
}

/**
 * Builds the content of a session file. Image paths are unique, lowercase ASCII and use only `a-z`, `0-9`, `-`, `.` and `/`
 * (the session name can have accents, symbols or be shared by several sessions). Screenshots whose trade is not in `trades`
 * are left out.
 */
export function buildSessionFile(input: BuildSessionFileInput): BuiltSessionFile {
  const folders = sessionFolders(input.sessions);
  const tradeById = new Map(input.trades.map((t) => [t.id, t]));
  const usedPaths = new Set<string>();
  const attachments: SessionFileAttachment[] = [];
  const images: BuiltSessionFile["images"] = [];

  for (const a of input.attachments) {
    const trade = tradeById.get(a.tradeId);
    const folder = trade ? folders.get(trade.sessionId) : undefined;
    if (!trade || !folder) continue;
    const stem = `images/${folder}/${trade.tradeNumber}-${a.stage ?? "shot"}-${shortId(a.id)}`;
    const ext = extensionForMime(a.mimeType);
    let path = `${stem}.${ext}`;
    for (let n = 2; usedPaths.has(path); n += 1) path = `${stem}-${n}.${ext}`;
    usedPaths.add(path);
    attachments.push({
      id: a.id,
      tradeId: a.tradeId,
      file: path,
      mimeType: a.mimeType,
      ...(a.caption !== undefined ? { caption: a.caption } : {}),
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
    });
    images.push({ path, bytes: a.bytes });
  }

  const used = symbolsInUse(input.sessions, input.trades);
  const data: SessionFile = {
    app: BACKUP_APP,
    kind: SESSION_FILE_KIND,
    version: SESSION_FILE_VERSION,
    exportedAt: input.exportedAt,
    sessions: [...input.sessions],
    trades: [...input.trades],
    customInstruments: input.customInstruments.filter((i) => i.isCustom && used.has(i.symbol)),
    attachments,
  };
  return { data, images };
}
