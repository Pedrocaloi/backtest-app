"use client";

import type { RarEngine } from "./session-archive";

/** Same-origin copy of node-unrar-js's `unrar.wasm` (see public/vendor/unrar.LICENSE.txt). Fetched only when a RAR is read. */
export const UNRAR_WASM_URL = "/vendor/unrar.wasm";

let wasm: Promise<ArrayBuffer> | undefined;

function fetchWasm(): Promise<ArrayBuffer> {
  wasm ??= fetch(UNRAR_WASM_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`Could not load the RAR reader (${UNRAR_WASM_URL}: HTTP ${response.status}).`);
      return response.arrayBuffer();
    })
    .catch((error) => {
      wasm = undefined; // let the next attempt try again
      throw error;
    });
  return wasm;
}

/**
 * Loads node-unrar-js and its wasm on demand, so none of it is in the main bundle. The wasm is passed in explicitly:
 * the library would otherwise resolve it relative to its own file, which a bundler does not keep.
 */
export async function loadRarEngine(): Promise<RarEngine> {
  const [{ createExtractorFromData }, wasmBinary] = await Promise.all([import("node-unrar-js/esm/index.esm.js"), fetchWasm()]);
  return (data) => createExtractorFromData({ wasmBinary, data });
}
