"use client";

/** Persistent storage (SPEC-v6 section 6): without it a browser may delete IndexedDB data when the disk is nearly full. */

export interface StorageStatus {
  /** False in browsers without the Storage API (or when it is blocked). */
  supported: boolean;
  persisted: boolean;
  /** Bytes used by this site. */
  usage?: number;
  /** Bytes the browser lets this site use (an estimate). */
  quota?: number;
}

function api(): StorageManager | undefined {
  return typeof navigator !== "undefined" ? navigator.storage : undefined;
}

export async function getStorageStatus(): Promise<StorageStatus> {
  const storage = api();
  if (!storage || typeof storage.persisted !== "function") return { supported: false, persisted: false };
  try {
    const persisted = await storage.persisted();
    const estimate = typeof storage.estimate === "function" ? await storage.estimate() : undefined;
    return { supported: true, persisted, usage: estimate?.usage, quota: estimate?.quota };
  } catch {
    return { supported: false, persisted: false };
  }
}

let requested = false;

/** Asks the browser to protect the data. Resolves whether it is protected; never throws. Asks once per page load unless `force`. */
export async function requestPersistentStorage(opts: { force?: boolean } = {}): Promise<boolean> {
  const storage = api();
  if (!storage || typeof storage.persist !== "function") return false;
  if (requested && !opts.force) return (await getStorageStatus()).persisted;
  requested = true;
  try {
    if (await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
