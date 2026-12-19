/** Triggers a browser download of a blob. Client-only. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Large files need time before the URL can be released.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Triggers a browser download of text content. Client-only. */
export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}
