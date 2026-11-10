/**
 * Build a safe Content-Disposition attachment header.
 * Never allow CR/LF or other controls into the header value (response-splitting).
 */
export function buildAttachmentDisposition(filename: string): string {
  let safe = '';
  for (const ch of filename) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code === 127) continue;
    if (ch === '"' || ch === '\\' || ch === ';') continue;
    safe += ch;
  }
  safe = safe.trim() || 'download.bin';
  if (safe.length > 180) safe = safe.slice(0, 180);
  // ASCII fallback filename= ; RFC 5987 filename* for UTF-8 when needed
  const ascii = Array.from(safe)
    .map((ch) => (ch.charCodeAt(0) <= 0x7e && ch.charCodeAt(0) >= 0x20 ? ch : '_'))
    .join('');
  const starred = encodeURIComponent(safe);
  return `attachment; filename="${ascii || 'download.bin'}"; filename*=UTF-8''${starred}`;
}
