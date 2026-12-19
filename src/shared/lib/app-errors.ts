/**
 * Errors the app throws on purpose. `classifyError` recognises them and turns them into friendly dialog copy,
 * so repositories and domain code can fail with a precise reason instead of a generic Error.
 */

export type RecordKind = "trade" | "session" | "screenshot" | "instrument";

/** A record the user acted on is gone (usually deleted in another tab). */
export class RecordNotFoundError extends Error {
  readonly entity: RecordKind;
  constructor(entity: RecordKind) {
    super(`The ${entity} no longer exists.`);
    this.name = "RecordNotFoundError";
    this.entity = entity;
  }
}

/** A backup file that is not JSON, not ours, or fails the schema. `problem` is the first schema problem in plain English. */
export class InvalidBackupError extends Error {
  readonly problem?: string;
  constructor(message: string, problem?: string) {
    super(message);
    this.name = "InvalidBackupError";
    this.problem = problem;
  }
}

export type ImageRejection = "not-image" | "too-large";

/** A file that cannot be attached as a screenshot. */
export class ImageRejectedError extends Error {
  readonly reason: ImageRejection;
  readonly fileName?: string;
  constructor(reason: ImageRejection, fileName?: string) {
    super(reason === "not-image" ? "Only images can be attached" : "This image is larger than 15 MB.");
    this.name = "ImageRejectedError";
    this.reason = reason;
    this.fileName = fileName;
  }
}

/**
 * The stored data changed between the preview and the import, and the import would now delete or overwrite more than the
 * user confirmed. Nothing was changed; the caller refreshes the preview and asks again.
 */
export class ImportChangedError extends Error {
  constructor() {
    super("The data on this computer changed after the preview.");
    this.name = "ImportChangedError";
  }
}

export type SessionFileProblem = "not-archive" | "damaged" | "password" | "no-data" | "newer-version" | "invalid-data";

/** A session file (ZIP or RAR) or a JSON backup that cannot be read. `problem` is the first schema problem in plain English. */
export class SessionFileError extends Error {
  readonly code: SessionFileProblem;
  readonly problem?: string;
  constructor(code: SessionFileProblem, problem?: string, cause?: unknown) {
    super(`Session file problem: ${code}${problem ? ` (${problem})` : ""}`, cause === undefined ? undefined : { cause });
    this.name = "SessionFileError";
    this.code = code;
    this.problem = problem;
  }
}
