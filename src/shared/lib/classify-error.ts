import { ImageRejectedError, InvalidBackupError, RecordNotFoundError, SessionFileError, type RecordKind, type SessionFileProblem } from "./app-errors";

export type ErrorKind = "quota" | "database" | "not-found" | "invalid-backup" | "session-file" | "not-image" | "image-too-large" | "unknown";

export interface TechnicalDetails {
  name: string;
  message: string;
  stack?: string;
}

export interface ClassifiedError {
  kind: ErrorKind;
  /** Friendly dialog title. */
  title: string;
  /** One sentence on what happened. */
  message: string;
  /** Extra plain-English detail (for example the first schema problem of a bad backup). */
  detail?: string;
  /** What to try next. */
  advice: string;
  technical: TechnicalDetails;
}

const DATABASE_ERROR_NAMES = new Set([
  "DatabaseClosedError",
  "VersionError",
  "VersionChangeError",
  "OpenFailedError",
  "UpgradeError",
  "BlockedError",
  "NoSuchDatabaseError",
]);

/**
 * Message fallback for errors that lost their Dexie name (re-thrown as plain Errors). "blocked" only counts next to a
 * database word: a bare "blocked" also appears in "pop-up blocked" download errors, which have nothing to do with IndexedDB.
 */
const DATABASE_MESSAGE =
  /database (has been )?closed|database connection is closing|(?:version change|transaction|database|indexeddb|dexie)\b[^|]*\bblocked\b|\bblocked\b[^|]*\b(?:version change|transaction|database|indexeddb|dexie)\b/i;

/** Names and messages along an error, its `inner` / `cause` chain and Dexie bulk failures. */
function walk(error: unknown, depth = 0, out: { names: string[]; messages: string[] } = { names: [], messages: [] }) {
  if (depth > 5 || error === null || error === undefined) return out;
  if (typeof error === "string") {
    out.messages.push(error);
    return out;
  }
  if (typeof error !== "object") return out;
  const e = error as { name?: unknown; message?: unknown; inner?: unknown; cause?: unknown; failures?: unknown };
  if (typeof e.name === "string") out.names.push(e.name);
  if (typeof e.message === "string") out.messages.push(e.message);
  walk(e.inner, depth + 1, out);
  walk(e.cause, depth + 1, out);
  if (Array.isArray(e.failures)) for (const f of e.failures.slice(0, 3)) walk(f, depth + 1, out);
  return out;
}

export function technicalDetailsOf(error: unknown): TechnicalDetails {
  if (error instanceof Error) return { name: error.name || "Error", message: error.message, ...(error.stack ? { stack: error.stack } : {}) };
  if (typeof error === "string") return { name: "Error", message: error };
  if (error && typeof error === "object") {
    const e = error as { name?: unknown; message?: unknown; stack?: unknown };
    const message = typeof e.message === "string" ? e.message : safeJson(error);
    return {
      name: typeof e.name === "string" ? e.name : "Error",
      message,
      ...(typeof e.stack === "string" ? { stack: e.stack } : {}),
    };
  }
  return { name: "Error", message: String(error) };
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

const ENTITY_SENTENCE: Record<RecordKind, string> = {
  trade: "This trade no longer exists. It may have been deleted in another tab.",
  session: "This session no longer exists. It may have been deleted in another tab.",
  screenshot: "This screenshot no longer exists. It may have been deleted in another tab.",
  instrument: "This instrument no longer exists. It may have been deleted in another tab.",
};

const SESSION_FILE_COPY: Record<SessionFileProblem, { title: string; message: string; advice: string }> = {
  "not-archive": {
    title: "This is not a session file",
    message: "The file is not a ZIP or RAR archive, or a JSON backup of this app.",
    advice: "Pick a ZIP exported from Sessions > Sessions manager (or a RAR made from one). Nothing was imported or changed.",
  },
  damaged: {
    title: "The file is damaged",
    message: "The archive could not be read. It may be incomplete or corrupted.",
    advice: "Copy the file again from the other computer (check that the copy finished) or export it again. Nothing was imported or changed.",
  },
  password: {
    title: "The file is password-protected",
    message: "The archive is encrypted, so it cannot be read.",
    advice: "Create the archive again without a password, then drop it here. Nothing was imported or changed.",
  },
  "no-data": {
    title: "This archive has no session data",
    message: "The archive does not contain a data.json file.",
    advice: "Use a file exported from Sessions > Sessions manager. If you compressed it again, keep data.json and the images folder together. Nothing was imported or changed.",
  },
  "newer-version": {
    title: "The file comes from a newer version",
    message: "This file was made by a newer version of the app, so it cannot be read safely.",
    advice: "Update the app on this computer to the same version as the other one, then try again. Nothing was imported or changed.",
  },
  "invalid-data": {
    title: "The session data is not valid",
    message: "The file does not contain valid session data.",
    advice: "Export the sessions again from the other computer. Nothing was imported or changed.",
  },
};

/**
 * Turns anything that was thrown into dialog copy. Pure: no logging, no DOM.
 * `action` is a gerund phrase ("saving the trade") used only by the generic fallback.
 */
export function classifyError(error: unknown, opts: { action?: string } = {}): ClassifiedError {
  const technical = technicalDetailsOf(error);

  if (error instanceof ImageRejectedError) {
    const tooLarge = error.reason === "too-large";
    return {
      kind: tooLarge ? "image-too-large" : "not-image",
      title: "This file can't be attached",
      message: tooLarge ? "This image is larger than 15 MB." : "Only images can be attached",
      detail: error.fileName ? `File: ${error.fileName}` : undefined,
      advice: tooLarge ? "Crop or compress the screenshot, then add it again." : "Choose a PNG, JPEG, WebP or GIF screenshot.",
      technical,
    };
  }

  if (error instanceof InvalidBackupError) {
    return {
      kind: "invalid-backup",
      title: "Invalid backup file",
      message: "This file is not a valid Trading Journal backup.",
      detail: error.problem,
      advice: "Pick a file exported from Settings > Data > Export backup. Nothing was imported or changed.",
      technical,
    };
  }

  if (error instanceof SessionFileError) {
    return { kind: "session-file", ...SESSION_FILE_COPY[error.code], detail: error.problem, technical };
  }

  if (error instanceof RecordNotFoundError) {
    return {
      kind: "not-found",
      title: "This record no longer exists",
      message: ENTITY_SENTENCE[error.entity],
      advice: "Reload the page to see the current data. If you still have the details, create the record again.",
      technical,
    };
  }

  const { names, messages } = walk(error);
  const text = messages.join(" | ");

  if (names.includes("QuotaExceededError") || /quota ?exceeded|exceeded the quota|storage (is )?full/i.test(text)) {
    return {
      kind: "quota",
      title: "Browser storage is full",
      message: "Browser storage is full. Delete old screenshots or export a backup and remove old sessions.",
      advice: "Free some space (screenshots take the most), then try again. Export a backup first if you want to keep what you remove.",
      technical,
    };
  }

  if (names.some((n) => DATABASE_ERROR_NAMES.has(n)) || DATABASE_MESSAGE.test(text)) {
    return {
      kind: "database",
      title: "The database is busy",
      message: "The database is busy or open in another tab with a different version. Close other tabs of the app and reload.",
      advice: "Close every other tab of this app, reload this page and try again.",
      technical,
    };
  }

  return {
    kind: "unknown",
    title: "Something went wrong",
    message: opts.action ? `Something went wrong while ${opts.action}.` : "Something went wrong.",
    advice: "Try again. If it keeps happening, reload the page, export a backup from Settings > Data and copy the technical details below when you report it.",
    technical,
  };
}

/** The text copied by the "Copy details" button. */
export function formatTechnicalDetails(classified: ClassifiedError, opts: { action?: string; url?: string; at?: string } = {}): string {
  const t = classified.technical;
  const lines = [
    `${classified.title}: ${classified.message}`,
    ...(classified.detail ? [classified.detail] : []),
    ...(opts.action ? [`Action: ${opts.action}`] : []),
    `Error: ${t.name}: ${t.message}`,
    ...(opts.url ? [`Page: ${opts.url}`] : []),
    ...(opts.at ? [`Time: ${opts.at}`] : []),
    ...(t.stack ? ["", t.stack.split("\n").slice(0, 12).join("\n")] : []),
  ];
  return lines.join("\n");
}
