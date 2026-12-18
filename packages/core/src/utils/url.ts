/** The schemes a link may use. Anything else (`javascript:`, `data:`, `file:`…) stays text. */
const SCHEMES = new Set(['http:', 'https:', 'mailto:']);

/**
 * The address when it is safe to open: an absolute `http`, `https` or `mailto` URL without
 * control characters. Otherwise null, and the cell shows its text as plain text.
 */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (!text || text.length > 2048 || /[\u0000-\u001f\u007f]/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!SCHEMES.has(url.protocol)) return null;
  if (url.protocol !== 'mailto:' && !url.hostname) return null;
  return text;
}
