import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SchoolProfilePatchSchema, SchoolSetupResponseSchema } from './school-setup.js';

test('profile patch rejects unknown fields', () => {
  assert.throws(() =>
    SchoolProfilePatchSchema.parse({
      displayName: 'Demo',
      databaseUrl: 'postgres://evil',
    }),
  );
});

test('setup response schema accepts derived checklist', () => {
  const parsed = SchoolSetupResponseSchema.parse({
    tenantId: '11111111-1111-4111-8111-111111111111',
    profile: null,
    checklist: [
      {
        code: 'school_profile',
        title: 'School profile',
        status: 'incomplete',
        requiredForPilot: true,
        detail: 'needed',
        urgency: 'orange',
        urgencyLabel: 'Due soon — open 4 days; finish this week',
        daysOpen: 4,
      },
    ],
    setupComplete: false,
  });
  assert.equal(parsed.checklist[0]?.status, 'incomplete');
  assert.equal(parsed.checklist[0]?.urgency, 'orange');
  assert.equal(parsed.setupComplete, false);
});

test('setup checklist rejects unknown urgency', () => {
  assert.throws(() =>
    SchoolSetupResponseSchema.parse({
      tenantId: '11111111-1111-4111-8111-111111111111',
      profile: null,
      checklist: [
        {
          code: 'school_profile',
          title: 'School profile',
          status: 'incomplete',
          requiredForPilot: true,
          detail: 'needed',
          urgency: 'purple',
          urgencyLabel: 'bad',
          daysOpen: 1,
        },
      ],
      setupComplete: false,
    }),
  );
});
