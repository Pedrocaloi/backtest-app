/** Content sniffing for dropped files. The extension is never trusted: people rename files and archives travel by chat. */

export type FileType = "zip" | "rar" | "json" | "unknown";

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0): boolean {
  return bytes.length >= at + signature.length && signature.every((b, i) => bytes[at + i] === b);
}

/** "PK" + 03 04 (entries), 05 06 (empty archive) or 07 08 (spanned). */
const ZIP_SIGNATURES = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
  [0x50, 0x4b, 0x07, 0x08],
] as const;
/** "Rar!" 1A 07 00 (RAR 1.5-4) or "Rar!" 1A 07 01 00 (RAR 5). */
const RAR_SIGNATURE = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07] as const;

/** A JSON document starts with an object after an optional UTF-8 byte order mark and whitespace. */
function looksLikeJsonObject(bytes: Uint8Array): boolean {
  let i = startsWith(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i += 1;
  return bytes[i] === 0x7b;
}

export function detectFileType(bytes: Uint8Array): FileType {
  if (ZIP_SIGNATURES.some((sig) => startsWith(bytes, sig))) return "zip";
  if (startsWith(bytes, RAR_SIGNATURE)) return "rar";
  if (looksLikeJsonObject(bytes)) return "json";
  return "unknown";
}

export interface ZipDirectoryEntry {
  /** Decoded the way fflate decodes it: UTF-8 when the flag says so, Latin-1 otherwise. */
  name: string;
  encrypted: boolean;
  /** CRC-32 of the uncompressed data, as recorded by the archiver. */
  crc: number;
}

/**
 * The central directory of a ZIP, or null when it cannot be found (not a ZIP, truncated, ZIP64).
 * fflate neither detects encryption nor checks CRC-32, so both are read from here.
 */
export function readZipDirectory(bytes: Uint8Array): ZipDirectoryEntry[] | null {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory record: signature 0x06054b50, within the last 22 + 65535 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (offset === 0xffffffff) return null;
  const entries: ZipDirectoryEntry[] = [];
  for (let n = 0; n < count && offset + 46 <= bytes.length; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) return entries;
    const flags = view.getUint16(offset + 8, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
    entries.push({
      name: flags & 0x800 ? new TextDecoder().decode(nameBytes) : String.fromCharCode(...nameBytes),
      encrypted: (flags & 0x1) !== 0,
      crc: view.getUint32(offset + 16, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** True when any entry of a ZIP has the "encrypted" flag. */
export function zipHasEncryptedEntries(bytes: Uint8Array): boolean {
  return readZipDirectory(bytes)?.some((e) => e.encrypted) ?? false;
}

let crcTable: Uint32Array | undefined;

/** CRC-32 (the one ZIP uses), as an unsigned number. */
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
