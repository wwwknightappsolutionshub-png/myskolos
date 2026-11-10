import { Controller, Get, Inject } from '@nestjs/common';
import type { Pool } from 'pg';
import { listBrandAssets, listPublicDocuments, listPublishedPlans, listTestimonials } from '@myskolos/db';
import { CONTROL_POOL } from './tenant.module.js';

/** Published marketing content only. Drafts are not returned. */
@Controller('public/marketing')
export class PublicMarketingController {
  constructor(@Inject(CONTROL_POOL) private readonly controlPool: Pool) {}

  @Get()
  async bundle() {
    const [documents, plans, testimonials, brand] = await Promise.all([
      listPublicDocuments(this.controlPool, true),
      listPublishedPlans(this.controlPool),
      listTestimonials(this.controlPool, true),
      listBrandAssets(this.controlPool, true),
    ]);
    return {
      documents,
      plans,
      testimonials,
      brand,
      registration: 'disabled',
      pricesAreIllustrative: true,
      livePayments: false,
    };
  }
}
