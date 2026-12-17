import { BadRequestException } from '@nestjs/common';

/** Fail closed on missing provider webhook authentication headers (defense in depth). */
export function requireWebhookHeader(
  value: string | string[] | undefined,
  code: string,
): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    throw new BadRequestException({ code, message: 'Webhook authentication header required' });
  }
  return trimmed;
}