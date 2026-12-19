# Spec v6: Session files and lighter screenshots

Delta over SPEC.md and SPEC-v2 to v5. Everything not mentioned here stays as it is.

## Goal

The journal is used by one person on two computers, without a server. They need to:

1. Export one or more sessions, with trades and screenshots, as one ZIP file.
2. Drop that file (ZIP, or a RAR made with WinRAR) on the other computer and get the newest version of everything.
3. Store screenshots as small as possible without a visible loss of quality.

## Hard rules

- UI copy, code, comments and docs in English.
- Domain logic is pure and tested. Browser APIs (canvas, files, wasm, Dexie) live in `infrastructure`.
- An import never changes data before the user confirms the preview.
- An import is one Dexie transaction: it applies completely or not at all. Decode images and build blobs before opening it.
- No Dexie schema version change: the new fields are optional and not indexed.
- Zod schemas strip unknown keys, so every new field must be added to the schemas.
- New dependencies: `fflate` (ZIP) and `node-unrar-js` (RAR reading) only. The app cannot create RAR files (license).

## 1. Screenshot compression

`addAttachment` compresses every screenshot before storing it, so all save paths are covered.

Order: `assertAttachable` on the original (15 MB limit stays), then compress, then store.

Policy (pure function, tested):

| Case | Result |
|---|---|
| GIF, SVG, or an animated WebP or PNG | Keep the original |
| WebP with the longest side at 2560 px or less | Keep the original, so an image is never re-encoded twice |
| Longest side over 2560 px | Scale down to 2560 px, keep the aspect ratio |
| Everything else | Encode both a lossless WebP (canvas quality 1) and a quality 0.9 WebP |
| Lossless is at most 25% larger than quality 0.9 | Use the lossless one |
| Otherwise | Use the quality 0.9 one |
| Result is not at least 10% smaller than the original | Keep the original |
| Decoding or encoding fails, or the returned blob is not `image/webp` | Keep the original |

Always try both encodings: for many charts Chrome's lossless WebP is larger than the PNG, while quality 0.9 is about half of it and text stays readable.

Compression never blocks saving: any failure falls back to the original. `canvas.toBlob` silently returns PNG for an unsupported type, so always check `blob.type`.

**Existing screenshots.** Settings › Data gets a "Screenshots" block with the count, the total size and an "Optimize screenshots" button. It asks for confirmation (originals are replaced), shows progress, processes one image at a time, and reports the size before and after. It replaces only the blob and the MIME type, never `updatedAt`.

## 2. Session file format

A ZIP with this content:

```
data.json
images/<session-slug>/<trade number>-<stage or "shot">-<short attachment id>.<ext>
```

`data.json`:

```ts
interface SessionFile {
  app: "backtest-journal";
  kind: "sessions";
  version: 1;
  exportedAt: string;
  sessions: BacktestSession[];
  trades: Trade[];
  customInstruments: InstrumentSpec[]; // only the custom ones these sessions or trades use
  attachments: {
    id: string; tradeId: string; file: string; mimeType: string;
    caption?: string; stage?: AttachmentStage; createdAt: string; updatedAt?: string;
  }[];
}
```

- `data.json` is compressed; images are stored without compression (they already are compressed).
- Image paths are unique, lowercase ASCII, and contain only `a-z`, `0-9`, `-`, `.` and `/`.
- App settings are not included: they belong to each computer.
- File name: `<session-slug>-YYYY-MM-DD.zip` for one session, `sessions-YYYY-MM-DD.zip` for several.

## 3. Reading a file

Detect the type from the first bytes, not from the extension:

| Content | Action |
|---|---|
| ZIP | `fflate` |
| RAR | `node-unrar-js`, loaded on demand so it is not in the main bundle |
| JSON backup of this app | Convert it to the same model with `parseBackup` |
| Anything else | Error |

- `data.json` may be inside a folder, because the user can extract the file and compress the folder again with WinRAR. Image paths are then relative to that folder. Accept `\` and `/` as separators.
- Extract only `data.json` and the images it lists.
- Check the CRC-32 of every extracted ZIP entry, because `fflate` does not. A wrong `data.json` is a damaged file; a wrong image is skipped with a warning.
- An image that is listed but missing, or that `imageRejection` refuses, is skipped with a warning. Its trade is still imported.
- A trade whose session is neither in the file nor in the journal, and an attachment whose trade is in neither, are skipped with a warning.

Errors use the existing failure dialog, with a clear title and advice for each case: not a ZIP or RAR, damaged file, password-protected file, archive without `data.json`, file made by a newer version of the app, and invalid data (reuse the plain-English path description of `parseBackup`).

## 4. Merge rules

One pure planner, used by this import and by the "merge" mode of the JSON backup in Settings › Data (today it skips every known id, so a trade closed on the other computer is never updated).

**Merge (default): the newest version wins, record by record.**

| Record | Result |
|---|---|
| Unknown id | Add |
| Known id, file has a later `updatedAt` | Update |
| Same `updatedAt` | Unchanged |
| This computer has a later `updatedAt` | Keep this one |

- Attachments get an optional `updatedAt`, set when the caption or the stage changes. Compare `updatedAt ?? createdAt`.
- Merge never deletes anything. Trades that exist only here are kept and counted.
- Custom instruments: add the unknown ones, keep the existing ones.
- A trade or screenshot whose id already exists under a different session or trade is skipped with a warning. An import never moves records.
- Trade numbers are merged apart from the rest of the record, because two computers can give the same number to different trades:
  1. A trade known on both sides takes the higher of its two numbers, whichever version of the record wins.
  2. Then, in each group of trades that share a number, the one with the earliest `createdAt` (then the lowest id) keeps it. The others move to the next numbers after the highest one, in that same order.
  3. This never changes `updatedAt`. After A imports B and B imports A, both have the same numbers, whatever happened before.

**Replace (per session, opt-in):** the session ends up exactly as in the file. Trades and screenshots that exist only here are deleted. This is how a deletion made on the other computer is carried over. Versions that are newer on this computer are overwritten by the ones in the file. The preview shows how many records will be deleted and how many newer ones will be overwritten. If either is not zero, the import button asks for a second confirmation that states both.

The confirmation always uses a plan computed after the last choice: "Import" is disabled while the preview is being updated, and a failed update restores the previous choice. Compute the plan again inside the transaction. If it would delete or overwrite more than the user confirmed, change nothing, refresh the preview and ask again.

## 5. Sessions manager dialog

A new "Sessions manager" button in the header of `/sessions`, also available when there are no sessions yet. It opens a dialog titled "Sessions manager".

**Start view**
- A drop zone: "Drop a ZIP or RAR file here" plus a "Choose file" button. The whole dialog accepts the drop. While it is open, a file dropped outside it must not make the browser open the file.
- The list of sessions with a checkbox, name, type, trade count, screenshot count and size. "Select all". Nothing is selected at first.
- "Export selected (N)", disabled at 0. The list scrolls inside the dialog when it is long.

**Preview view** (after reading a file)
- The file name and its export date.
- Per session: name, "New" or "Already here", and the counts that are not zero: added, updated, newer on this computer, only on this computer, unchanged, and the screenshots.
- For sessions that are already here: a "Merge" / "Replace" choice.
- The warnings, if any.
- "Import" and "Back". If nothing would change, say "Everything is already up to date" and disable "Import".

**Result view:** what was added, updated and deleted, and a "Done" button.

Each row of the sessions table also gets an "Export" action that downloads that session directly.

The dialog is fully usable with the keyboard, shows a busy state while it reads or writes, ignores a second click while busy, and cannot be closed during the import.

## 6. Storage protection

Browsers can delete IndexedDB data when the disk is full unless storage is marked persistent. Call `navigator.storage.persist()` once after a session is created or imported. Settings › Data shows whether storage is protected, the space used, and a "Protect storage" button when it is not. Handle browsers without this API.

## Tests (minimum)

- Compression policy: every row of the table in section 1, including a lossless result larger than the original with a small quality 0.9 one.
- Session file: build and read back gives the same sessions, trades and image bytes; unique safe paths with accents, symbols and repeated names; only used custom instruments.
- Reading: ZIP, real RAR fixture, JSON backup, nested folder, backslash paths, missing image, damaged file, wrong file, newer version, invalid data.
- Merge: every row of the merge table for sessions, trades and attachments; nothing is deleted in merge mode; replace mode counts and deletions; orphan records.
- Trade numbers: randomized histories on two computers (adds, edits, imports in both directions) always end with the same unique numbers after A imports B and B imports A.
- Replace: the counts of deleted and overwritten records, and no change when the data grew after the confirmation.
- JSON backup merge now updates a trade that was closed on the other computer.

## Acceptance

- `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- In the browser: export a session with screenshots, delete it, import the file by drag and drop, and everything comes back, images included.
- README documents the two-computer workflow.
