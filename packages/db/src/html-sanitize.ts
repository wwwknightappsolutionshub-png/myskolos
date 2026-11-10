/**
 * Allowlisted HTML sanitizer for platform email template bodies.
 * Strips scripts, event handlers, and unknown tags — fail closed on unsafe markup.
 */

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'a',
  'h1',
  'h2',
  'h3',
  'span',
  'div',
]);

function stripDangerous(html: string): string {
  return html
    .replace(
      /<\s*(script|style|iframe|object|embed|link|meta|form|input|button)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      '',
    )
    .replace(
      /<\s*(script|style|iframe|object|embed|link|meta|form|input|button)[^>]*\/?\s*>/gi,
      '',
    )
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function sanitizeTag(tag: string, isClosing: boolean, attrs: string): string {
  const name = tag.toLowerCase();
  if (!ALLOWED_TAGS.has(name)) return '';
  if (isClosing) return `</${name}>`;
  if (name === 'br') return '<br />';
  if (name === 'a') {
    const hrefMatch = attrs.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
    let href = hrefMatch ? (hrefMatch[2] ?? hrefMatch[3] ?? hrefMatch[4] ?? '') : '';
    href = href.trim();
    if (!href || /^javascript:/i.test(href) || /^data:/i.test(href)) {
      return '<a>';
    }
    const safe = href.replace(/"/g, '&quot;');
    return `<a href="${safe}">`;
  }
  return `<${name}>`;
}

/** Sanitize email HTML to an allowlisted subset. */
export function sanitizeEmailHtml(input: string, maxLen = 50_000): string {
  const raw = String(input ?? '').slice(0, maxLen);
  const cleaned = stripDangerous(raw);
  return cleaned.replace(
    /<\s*(\/?)\s*([a-z0-9]+)([^>]*)>/gi,
    (_m, slash: string, tag: string, attrs: string) =>
      sanitizeTag(tag, slash === '/', attrs),
  );
}

/** Plain-text fallback from HTML (very small). */
export function htmlToPlainText(html: string): string {
  return String(html ?? '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*p\s*>/gi, '\n\n')
    .replace(/<\/\s*li\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
