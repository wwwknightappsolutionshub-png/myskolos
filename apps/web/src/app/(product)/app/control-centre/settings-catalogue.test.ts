import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SETTINGS_SECTIONS, channelHeadline, paystackHeadline } from './settings-catalogue';

describe('settings catalogue', () => {
  it('groups the existing school settings and leaves platform restore out', () => {
    const titles = SETTINGS_SECTIONS.flatMap((section) => section.cards.map((card) => card.title));
    assert.ok(titles.includes('School details'));
    assert.ok(titles.includes('Notifications and quiet hours'));
    assert.ok(titles.includes('Payments'));
    assert.equal(titles.some((title) => /restore|backup database|reset to default/i.test(title)), false);
    assert.equal(
      SETTINGS_SECTIONS.some((section) => section.cards.some((card) => card.href.includes('platform'))),
      false,
    );
  });

  it('does not call a channel connected unless the stored status says so', () => {
    assert.equal(channelHeadline('Connected and active'), 'Connected and active');
    assert.equal(channelHeadline('Platform unavailable'), 'Not configured');
    assert.equal(channelHeadline('Awaiting configuration'), 'Not configured');
    assert.equal(channelHeadline('Disabled by school'), 'Not configured');
    assert.equal(paystackHeadline(false), 'Not configured');
    assert.equal(paystackHeadline(true), 'Connected and active');
  });
});
