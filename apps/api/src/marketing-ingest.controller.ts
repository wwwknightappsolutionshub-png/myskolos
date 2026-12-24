import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
} from '@nestjs/common';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  claimMarketingLeadWelcomeSendSlot,
  marketingLeadWelcomeReceiptKey,
  recordTemplateSendReceipt,
  upsertMarketingLead,
} from '@myskolos/db';
import { CONTROL_POOL, ENV } from './tenant.module.js';
import {
  buildMarketingLeadWelcomeEmail,
  dispatchTransactionalEmail,
  renderSystemEmailTemplate,
} from './email-dispatch.js';
import { deliverMarketingContactEmailToOps } from './marketing-contact-ops-mail.js';
import {
  marketingIngestSecretMatches,
  resolveMarketingContactIngestSecret,
} from './marketing-ingest-auth.js';
import { consumeMarketingIngestRate } from './marketing-ingest-rate.js';

const FIELD_CEILING = {
  name: 500,
  email: 320,
  organisation: 500,
  message: 4000,
  ipHash: 128,
} as const;

function rejectOversizedFields(body: Record<string, unknown>): void {
  for (const [key, max] of Object.entries(FIELD_CEILING)) {
    const v = body[key];
    if (typeof v === 'string' && v.length > max) {
      throw new BadRequestException({
        code: 'MARKETING_LEAD_INVALID_INPUT',
        message: 'Invalid inquiry fields',
      });
    }
  }
}

function normalizeIpHash(raw: string): string {
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed) return 'unknown';
  if (/^[a-f0-9]{8,64}$/i.test(trimmed)) return trimmed.toLowerCase();
  return 'unknown';
}

@Controller('internal/marketing')
export class MarketingIngestController {
  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  @Post('contact')
  @HttpCode(202)
  async ingestContact(
    @Headers('x-myskolos-marketing-ingest') ingestSecret: string | undefined,
    @Body()
    body: {
      name?: string;
      email?: string;
      organisation?: string;
      message?: string;
      ipHash?: string;
    },
  ) {
    const expected = resolveMarketingContactIngestSecret();
    if (!expected || !marketingIngestSecretMatches(ingestSecret, expected)) {
      throw new ForbiddenException({ code: 'INGEST_FORBIDDEN', message: 'Forbidden' });
    }

    rejectOversizedFields(body as Record<string, unknown>);
    const ipHash = normalizeIpHash(String(body.ipHash ?? ''));
    if (!consumeMarketingIngestRate(ipHash)) {
      throw new HttpException(
        { code: 'INGEST_RATE_LIMITED', message: 'Too many inquiries from this network.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    try {
      const { lead, created } = await upsertMarketingLead(this.controlPool, {
        name: String(body.name ?? ''),
        email: String(body.email ?? ''),
        organisation: String(body.organisation ?? ''),
        message: String(body.message ?? ''),
        ipHash,
      });

      const opsMail = await deliverMarketingContactEmailToOps({
        name: lead.name,
        email: lead.emailNormalized,
        organisation: lead.organisation,
        message: lead.message,
      });

      let welcomeDispatch: string = 'skipped_rate_limit';
      const claimed = await claimMarketingLeadWelcomeSendSlot(
        this.controlPool,
        lead.emailNormalized,
      );
      if (claimed) {
        const receiptKey = marketingLeadWelcomeReceiptKey(
          lead.emailNormalized,
          claimed.claimedAt.getTime(),
        );
        const marketingUrl = this.env.APP_PUBLIC_URL.replace(/\/$/, '');
        const fallback = buildMarketingLeadWelcomeEmail({
          leadName: lead.name,
          organisation: lead.organisation,
          leadEmail: lead.emailNormalized,
          marketingUrl,
        });
        const templated = await renderSystemEmailTemplate(
          this.controlPool,
          'marketing_lead_welcome',
          {
            leadName: lead.name,
            organisation: lead.organisation,
            leadEmail: lead.emailNormalized,
            marketingUrl,
          },
        );
        const emailResult = await dispatchTransactionalEmail(this.controlPool, {
          to: lead.emailNormalized,
          subject: templated?.subject ?? fallback.subject,
          text: templated?.text ?? fallback.text,
          ...(templated?.html ? { html: templated.html } : {}),
          purpose: 'marketing_lead_welcome',
        });
        welcomeDispatch = emailResult.status;
        if (emailResult.status === 'outbox' || emailResult.status === 'smtp_sent') {
          await recordTemplateSendReceipt(this.controlPool, {
            systemKey: 'marketing_lead_welcome',
            recipientEmail: lead.emailNormalized,
            purpose: 'marketing_lead_welcome',
            receiptKey,
          });
        }
      }

      return {
        ok: true,
        leadId: lead.id,
        created,
        opsMail,
        welcomeDispatch,
      };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'MARKETING_LEAD_INVALID_EMAIL' || err.code === 'MARKETING_LEAD_INVALID_INPUT') {
          throw new BadRequestException({ code: err.code, message: err.message });
        }
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      if (err instanceof HttpException) throw err;
      throw err;
    }
  }
}