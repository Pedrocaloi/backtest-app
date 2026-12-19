import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import { imageRejection } from "@/modules/trades/domain/image-rules";
import type { AttachmentStage, Trade } from "@/modules/trades/domain/types";
import { InvalidBackupError, SessionFileError } from "@/shared/lib/app-errors";
import { base64ToBytes, parseBackup, type BackupFile } from "../domain/backup";
import { crc32, detectFileType, readZipDirectory } from "../domain/file-type";
import {
  DATA_FILE_NAME,
  archiveFolder,
  buildSessionFile,
  findDataFile,
  isJunkEntry,
  normalizeArchivePath,
  parseSessionFile,
  type BuildSessionFileInput,
} from "../domain/session-file";

/**
 * Reading and writing session files. No browser APIs besides Blob, so it runs in the tests too.
 * RAR support comes through `ReadDeps.loadRar`, which the app implements with a dynamic import (see unrar-loader.ts).
 */

/** A screenshot ready to be stored: the image is already a Blob, so no decoding happens inside a Dexie transaction. */
export interface ImportAttachment {
  id: string;
  tradeId: string;
  blob: Blob;
  mimeType: string;
  caption?: string;
  stage?: AttachmentStage;
  /** Missing in old JSON backups. */
  createdAt?: string;
  updatedAt?: string;
}

/** Everything a file contains, in the one model the importer works with. */
export interface ImportBundle {
  source: "zip" | "rar" | "json";
  exportedAt: string;
  sessions: BacktestSession[];
  trades: Trade[];
  customInstruments: InstrumentSpec[];
  attachments: ImportAttachment[];
  /** Listed in the file but not readable: skipped, and never deleted from this computer by a replace. */
  unreadableAttachmentIds: Set<string>;
  /** JSON backups only. */
  settings: AppSettings | null;
  warnings: string[];
}

/** The part of node-unrar-js's Extractor that is used. Structural, so the browser (ESM) and Node (CJS) builds both fit. */
export interface RarExtractor {
  getFileList(): {
    arcHeader: { flags: { headerEncrypted: boolean } };
    fileHeaders: Iterable<{ name: string; flags: { directory: boolean; encrypted: boolean } }>;
  };
  extract(options: { files: string[] }): { files: Iterable<{ fileHeader: { name: string }; extraction?: Uint8Array }> };
}

export type RarEngine = (data: ArrayBuffer) => Promise<RarExtractor>;

export interface ReadDeps {
  loadRar: () => Promise<RarEngine>;
}

/* -------------------------------------------------------------------------- */
/* Writing                                                                      */
/* -------------------------------------------------------------------------- */

/** The ZIP of `buildSessionFile`: `data.json` compressed, images stored as they are (they already are compressed). */
export function buildSessionArchive(input: BuildSessionFileInput): Uint8Array {
  const built = buildSessionFile(input);
  const files: Zippable = { [DATA_FILE_NAME]: [strToU8(JSON.stringify(built.data)), { level: 6 }] };
  for (const image of built.images) files[image.path] = [image.bytes, { level: 0 }];
  return zipSync(files);
}

/* -------------------------------------------------------------------------- */
/* Reading                                                                      */
/* -------------------------------------------------------------------------- */

interface ArchiveEntries {
  /** Keyed by normalized path. */
  files: Map<string, Uint8Array>;
  /** Normalized paths whose content does not match the CRC-32 recorded in the archive. */
  corrupt: Set<string>;
}

/** Reads the entries whose normalized path `want` accepts. */
interface ArchiveSource {
  read(want: (path: string) => boolean): Promise<ArchiveEntries>;
}

function zipSource(bytes: Uint8Array): ArchiveSource {
  const directory = readZipDirectory(bytes);
  if (directory?.some((e) => e.encrypted)) throw new SessionFileError("password");
  const expectedCrc = new Map((directory ?? []).map((e) => [e.name, e.crc]));
  return {
    async read(want) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(bytes, {
          filter: (file) => {
            const path = normalizeArchivePath(file.name);
            return !path.endsWith("/") && !isJunkEntry(path) && want(path);
          },
        });
      } catch (error) {
        throw new SessionFileError("damaged", undefined, error);
      }
      // fflate does not check CRC-32: a bit flipped in transit would otherwise import silently.
      const files = new Map<string, Uint8Array>();
      const corrupt = new Set<string>();
      for (const [name, data] of Object.entries(entries)) {
        const path = normalizeArchivePath(name);
        files.set(path, data);
        const expected = expectedCrc.get(name);
        if (expected !== undefined && crc32(data) !== expected) corrupt.add(path);
      }
      return { files, corrupt };
    },
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
}

function rarFailure(error: unknown): SessionFileError {
  if (error instanceof SessionFileError) return error;
  const reason = (error as { reason?: unknown } | null)?.reason;
  if (reason === "ERAR_MISSING_PASSWORD" || reason === "ERAR_BAD_PASSWORD") return new SessionFileError("password", undefined, error);
  return new SessionFileError("damaged", undefined, error);
}

async function rarSource(bytes: Uint8Array, loadRar: ReadDeps["loadRar"]): Promise<ArchiveSource> {
  const engine = await loadRar();
  return {
    async read(want) {
      const out = new Map<string, Uint8Array>();
      const none = new Set<string>(); // unrar verifies its own checksums and fails with ERAR_BAD_DATA
      try {
        const extractor = await engine(toArrayBuffer(bytes));
        const list = extractor.getFileList();
        if (list.arcHeader.flags.headerEncrypted) throw new SessionFileError("password");
        const wanted = new Map<string, string>();
        for (const header of list.fileHeaders) {
          const path = normalizeArchivePath(header.name);
          if (header.flags.directory || isJunkEntry(path) || !want(path)) continue;
          if (header.flags.encrypted) throw new SessionFileError("password");
          wanted.set(header.name, path);
        }
        if (wanted.size === 0) return { files: out, corrupt: none };
        // `files` is a lazy iterator: the content is only produced while it is consumed.
        for (const item of extractor.extract({ files: [...wanted.keys()] }).files) {
          if (item.extraction) out.set(wanted.get(item.fileHeader.name) ?? normalizeArchivePath(item.fileHeader.name), item.extraction);
        }
      } catch (error) {
        throw rarFailure(error);
      }
      return { files: out, corrupt: none };
    },
  };
}

function toBlob(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes as unknown as BlobPart], { type });
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Turns an old or new JSON backup into the common model. */
export function backupToBundle(backup: BackupFile): ImportBundle {
  return {
    source: "json",
    exportedAt: backup.exportedAt,
    sessions: backup.sessions,
    trades: backup.trades,
    customInstruments: backup.customInstruments,
    attachments: backup.attachments.map((a) => ({
      id: a.id,
      tradeId: a.tradeId,
      blob: toBlob(base64ToBytes(a.dataBase64), a.mimeType),
      mimeType: a.mimeType,
      caption: a.caption,
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
    })),
    unreadableAttachmentIds: new Set(),
    settings: backup.settings,
    warnings: [],
  };
}

async function readArchive(source: ArchiveSource, kind: "zip" | "rar"): Promise<ImportBundle> {
  // Pass 1: only `data.json` (the closest one to the top, since the user may have compressed a folder).
  const candidates = await source.read((path) => path.split("/").pop()!.toLowerCase() === DATA_FILE_NAME);
  const dataPath = findDataFile([...candidates.files.keys()]);
  if (!dataPath) throw new SessionFileError("no-data");
  if (candidates.corrupt.has(dataPath)) throw new SessionFileError("damaged");
  const parsed = parseSessionFile(strFromU8(candidates.files.get(dataPath)!));
  if (!parsed.ok) throw new SessionFileError(parsed.code, parsed.problem);
  const file = parsed.file;

  // Pass 2: only the images data.json lists, relative to the folder that holds it.
  const folder = archiveFolder(dataPath);
  const pathOf = (relative: string) => folder + normalizeArchivePath(relative);
  const wanted = new Set(file.attachments.map((a) => pathOf(a.file)));
  const found = wanted.size > 0 ? await source.read((path) => wanted.has(path)) : { files: new Map<string, Uint8Array>(), corrupt: new Set<string>() };
  const images = found.files;

  const tradeNumber = new Map(file.trades.map((t) => [t.id, t.tradeNumber]));
  const attachments: ImportAttachment[] = [];
  const unreadable = new Set<string>();
  let missing = 0;
  let damaged = 0;
  let notImages = 0;
  let tooLarge = 0;
  let example: string | undefined;
  for (const a of file.attachments) {
    const bytes = images.get(pathOf(a.file));
    if (!bytes) {
      missing += 1;
      unreadable.add(a.id);
      example ??= `trade ${tradeNumber.get(a.tradeId) ?? "?"}: ${a.file}`;
      continue;
    }
    if (found.corrupt.has(pathOf(a.file))) {
      damaged += 1;
      unreadable.add(a.id);
      continue;
    }
    const rejection = imageRejection({ type: a.mimeType, size: bytes.length });
    if (rejection) {
      if (rejection === "too-large") tooLarge += 1;
      else notImages += 1;
      unreadable.add(a.id);
      continue;
    }
    attachments.push({
      id: a.id,
      tradeId: a.tradeId,
      blob: toBlob(bytes, a.mimeType),
      mimeType: a.mimeType,
      caption: a.caption,
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
    });
  }

  const warnings: string[] = [];
  if (missing > 0) warnings.push(`Skipped ${plural(missing, "screenshot")} listed in the file but missing from the archive (${example}). Their trades are still imported.`);
  if (damaged > 0) warnings.push(`Skipped ${plural(damaged, "screenshot")} whose data is damaged (the checksum does not match). Their trades are still imported.`);
  if (tooLarge > 0) warnings.push(`Skipped ${plural(tooLarge, "screenshot")} larger than 15 MB. Their trades are still imported.`);
  if (notImages > 0) warnings.push(`Skipped ${plural(notImages, "file")} that ${notImages === 1 ? "is" : "are"} not ${notImages === 1 ? "an image" : "images"}. Their trades are still imported.`);

  return {
    source: kind,
    exportedAt: file.exportedAt,
    sessions: file.sessions,
    trades: file.trades,
    customInstruments: file.customInstruments,
    attachments,
    unreadableAttachmentIds: unreadable,
    settings: null,
    warnings,
  };
}

/**
 * Reads a dropped file into an ImportBundle. The type comes from the first bytes, not from the extension.
 * Throws SessionFileError (not an archive, damaged, password-protected, no data.json, newer version, invalid data) or
 * InvalidBackupError for a JSON backup that does not validate. Nothing is stored here.
 */
export async function readImportFile(bytes: Uint8Array, deps: ReadDeps): Promise<ImportBundle> {
  switch (detectFileType(bytes)) {
    case "zip":
      return readArchive(zipSource(bytes), "zip");
    case "rar":
      return readArchive(await rarSource(bytes, deps.loadRar), "rar");
    case "json": {
      const parsed = parseBackup(strFromU8(bytes));
      if (!parsed.ok) {
        if (parsed.code === "newer-version") throw new SessionFileError("newer-version", parsed.problem);
        throw new InvalidBackupError(parsed.error, parsed.problem);
      }
      return backupToBundle(parsed.backup);
    }
    default:
      throw new SessionFileError("not-archive");
  }
}
