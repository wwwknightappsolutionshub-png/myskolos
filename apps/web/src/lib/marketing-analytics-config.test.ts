import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readGoogleSiteVerification,
  readMarketingAnalyticsConfig,
  readMetaDomainVerification,
} from './marketing-analytics-config';

test('analytics disabled without IDs', () => {
  const cfg = readMarketingAnalyticsConfig({
    NODE_ENV: 'production',
    GTM_ID: '',
  });
  assert.equal(cfg.enabled, false);
});

test('analytics enabled on production when GA id set', () => {
  const cfg = readMarketingAnalyticsConfig({
    NODE_ENV: 'production',
    GA_MEASUREMENT_ID: 'G-TEST123',
  });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.gaMeasurementId, 'G-TEST123');
});

test('GTM takes precedence props; GA still readable when both set', () => {
  const cfg = readMarketingAnalyticsConfig({
    NODE_ENV: 'production',
    GTM_ID: 'GTM-ABC',
    GA_MEASUREMENT_ID: 'G-TEST123',
  });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.gtmId, 'GTM-ABC');
});

test('MARKETING_ANALYTICS=0 disables even with IDs', () => {
  const cfg = readMarketingAnalyticsConfig({
    NODE_ENV: 'production',
    META_PIXEL_ID: '123',
    MARKETING_ANALYTICS: '0',
  });
  assert.equal(cfg.enabled, false);
});

test('verification env prefers server keys', () => {
  assert.equal(
    readGoogleSiteVerification({ GOOGLE_SITE_VERIFICATION: 'google-token' }),
    'google-token',
  );
  assert.equal(
    readMetaDomainVerification({ META_DOMAIN_VERIFICATION: 'fb-token' }),
    'fb-token',
  );
});