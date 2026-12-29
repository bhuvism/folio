/** The real type, read from the file's first bytes; the browser's claim is ignored. */
export function sniffMime(bytes: Uint8Array): string | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  return null;
}

/** Tariffs may also be Excel files, which are zip archives. */
export function sniffTariff(bytes: Uint8Array): string | null {
  if ([0x50, 0x4b, 0x03, 0x04].every((b, i) => bytes[i] === b)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return sniffMime(bytes);
}

/** For display only; files are stored under generated ids. */
export function cleanName(raw: string | undefined): string {
  const name = (raw ?? '').replace(/[\p{Cc}\p{Cf}/\\]/gu, ' ').trim();
  return Array.from(name).slice(0, 120).join('') || 'Untitled';
}
