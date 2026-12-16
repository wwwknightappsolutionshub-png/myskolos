import type { Request, Response, NextFunction } from 'express';
import { SENSITIVE_AUTH_POST_PATHS } from '@myskolos/contracts';

const SENSITIVE_AUTH_POST_SET = new Set<string>(SENSITIVE_AUTH_POST_PATHS);

const CRAWLER_UA =
  /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|applebot|petalbot|bytespider|semrushbot|ahrefsbot|mj12bot|dotbot|rogerbot|screaming\s*frog|gptbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|amazonbot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|curl\/|wget\/|python-requests|aiohttp|httpx\/|go-http-client|java\/|okhttp|scrapy|libwww|httpclient|nuclei|zgrab|masscan|nikto|sqlmap|dirbuster|gobuster|wpscan/i;

export function isKnownAutomatedUserAgent(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').trim();
  if (!ua) return true;
  if (ua.length < 12) return true;
  return CRAWLER_UA.test(ua);
}

export function blockAutomatedAuthClients(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'POST' || !SENSITIVE_AUTH_POST_SET.has(req.path)) {
    next();
    return;
  }
  if (isKnownAutomatedUserAgent(typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null)) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(403).json({ code: 'AUTOMATED_CLIENT_DENIED', message: 'Forbidden' });
    return;
  }
  next();
}