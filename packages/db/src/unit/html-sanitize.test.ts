import assert from 'node:assert/strict';
import test from 'node:test';
import { htmlToPlainText, sanitizeEmailHtml } from '../html-sanitize.js';
import {
  applyMergeFields,
  renderPlatformEmailTemplate,
  type PlatformEmailTemplate,
} from '../platform-email-templates.js';

test('sanitizeEmailHtml strips script and event handlers', () => {
  const dirty =
    '<p onclick="alert(1)">Hi</p><script>evil()</script><a href="javascript:alert(1)">x</a>';
  const clean = sanitizeEmailHtml(dirty);
  assert.doesNotMatch(clean, /script/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<p>Hi<\/p>/);
});

test('applyMergeFields replaces known keys', () => {
  assert.equal(applyMergeFields('Hello {{ownerName}}', { ownerName: 'Ada' }), 'Hello Ada');
  assert.equal(applyMergeFields('Missing {{nope}}', {}), 'Missing ');
});

test('renderPlatformEmailTemplate includes brand shell and CTA', () => {
  const template: PlatformEmailTemplate = {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 't',
    systemKey: 'incomplete_onboarding',
    name: 't',
    description: '',
    subject: 'Sub {{schoolName}}',
    preheader: 'pre',
    heading: 'Head',
    bodyHtml: '<p>Body {{incompleteStages}}</p>',
    ctaLabel: 'Open',
    ctaUrl: '{{setupUrl}}',
    footerHtml: '<p>Foot</p>',
    isSystem: true,
    updatedAt: new Date().toISOString(),
    updatedByPlatformAccountId: null,
  };
  const rendered = renderPlatformEmailTemplate(template, {
    schoolName: 'Alpha',
    incompleteStages: 'Campus',
    setupUrl: 'https://a.test/app/setup',
  });
  assert.equal(rendered.subject, 'Sub Alpha');
  assert.match(rendered.html, /MySkolOS/);
  assert.match(rendered.html, /#00203F/);
  assert.match(rendered.html, /https:\/\/a\.test\/app\/setup/);
  assert.match(rendered.text, /Campus/);
  assert.equal(htmlToPlainText('<p>A</p>'), 'A');
});
