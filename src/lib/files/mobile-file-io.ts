export const SPREADSHEET_FILE_ACCEPT =
  ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/csv";

/**
 * Mobile-safe Blob download helper for iOS Safari, Android Chrome, and Zalo/Facebook in-app browsers:
 * appends the hidden anchor to document.body, dispatches the click, and delays Object URL revocation
 * so slower mobile download managers can stream the full Blob without getting 0-byte files.
 */
export function triggerBlobDownload(
  blob: Blob,
  fileName: string,
  revokeDelayMs = 10_000
): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";

  const body = document.body;
  if (body) {
    body.appendChild(a);
  }
  a.click();

  window.setTimeout(() => {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }, revokeDelayMs);
}
