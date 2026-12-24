import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestEnv, destroyTestEnv } from './test-harness.js';
import {
  canonicalMarketingEmail,
  claimMarketingLeadWelcomeSendSlot,
  marketingLeadWelcomeSentWithin24h,
  upsertMarketingLead,
} from '../marketing-leads.js';

test('upsertMarketingLead keeps one row per normalized email', async () => {
  const env = await createTestEnv();
  const stamp = Date.now();
  const email = `lead.${stamp}@school.test`;
  try {
    const first = await upsertMarketingLead(env.controlPool, {
      email,
      name: 'Ada Okonkwo',
      organisation: 'Synthetic Academy',
      message: 'First inquiry about MySkolOS for our secondary school.',
      ipHash: 'test-ip-hash',
    });
    assert.equal(first.created, true);
    const second = await upsertMarketingLead(env.controlPool, {
      email: email.toUpperCase(),
      name: 'Ada O.',
      organisation: 'Synthetic Academy Ltd',
      message: 'Follow-up inquiry with updated organisation name.',
      ipHash: 'test-ip-hash-2',
    });
    assert.equal(second.created, false);
    assert.equal(second.lead.id, first.lead.id);
    assert.equal(second.lead.organisation, 'Synthetic Academy Ltd');
    assert.equal(canonicalMarketingEmail(email), first.lead.emailNormalized);
  } finally {
    await destroyTestEnv(env);
  }
});

test('claimMarketingLeadWelcomeSendSlot allows one claim per rolling window', async () => {
  const env = await createTestEnv();
  const stamp = Date.now();
  const email = `welcome.${stamp}@school.test`;
  try {
    await upsertMarketingLead(env.controlPool, {
      email,
      name: 'Test User',
      organisation: 'Test Org',
      message: 'Checking welcome email rate window behaviour.',
      ipHash: 'ip',
    });
    const normalized = canonicalMarketingEmail(email)!;
    assert.equal(await marketingLeadWelcomeSentWithin24h(env.controlPool, normalized), false);
    const first = await claimMarketingLeadWelcomeSendSlot(env.controlPool, normalized);
    assert.ok(first?.leadId);
    const second = await claimMarketingLeadWelcomeSendSlot(env.controlPool, normalized);
    assert.equal(second, null);
    assert.equal(await marketingLeadWelcomeSentWithin24h(env.controlPool, normalized), true);
  } finally {
    await destroyTestEnv(env);
  }
});