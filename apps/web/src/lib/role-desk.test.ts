import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FINANCE_DESK_CARDS,
  FORM_CLASS_DESK_CARD,
  HOSTEL_DESK_CARDS,
  LIBRARY_DESK_CARDS,
  MEDICS_DESK_CARDS,
  STORE_DESK_CARDS,
  TEACHER_DESK_CARDS,
  TRANSPORT_DESK_CARDS,
} from './role-desk';

describe('role desk cards', () => {
  it('lists seven clinic tools as their own pages', () => {
    assert.equal(MEDICS_DESK_CARDS.length, 7);
    assert.ok(MEDICS_DESK_CARDS.every((c) => c.href.startsWith('/app/facilities/medics/')));
    assert.ok(MEDICS_DESK_CARDS.some((c) => c.label === 'Behaviour'));
    assert.ok(MEDICS_DESK_CARDS.some((c) => c.label === 'PE excuses'));
    assert.ok(MEDICS_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(MEDICS_DESK_CARDS.map((c) => c.icon)).size, MEDICS_DESK_CARDS.length);
  });

  it('lists seven hostel tools with distinct icons', () => {
    assert.equal(HOSTEL_DESK_CARDS.length, 7);
    assert.ok(HOSTEL_DESK_CARDS.every((c) => c.href.startsWith('/app/facilities/hostels/')));
    assert.ok(HOSTEL_DESK_CARDS.some((c) => c.label === 'House Lists'));
    assert.ok(HOSTEL_DESK_CARDS.some((c) => c.label === 'Leave-Out'));
    assert.ok(HOSTEL_DESK_CARDS.some((c) => c.label === 'Incident'));
    assert.ok(HOSTEL_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(HOSTEL_DESK_CARDS.map((c) => c.icon)).size, HOSTEL_DESK_CARDS.length);
  });

  it('lists seven transport desk tools with distinct icons', () => {
    assert.equal(TRANSPORT_DESK_CARDS.length, 7);
    assert.ok(TRANSPORT_DESK_CARDS.every((c) => c.href.startsWith('/app/facilities/transport?tab=')));
    assert.ok(TRANSPORT_DESK_CARDS.some((c) => c.label === 'Today list'));
    assert.ok(TRANSPORT_DESK_CARDS.some((c) => c.label === 'SOS'));
    assert.ok(TRANSPORT_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(TRANSPORT_DESK_CARDS.map((c) => c.icon)).size, TRANSPORT_DESK_CARDS.length);
  });

  it('lists six store desk tools with distinct icons', () => {
    assert.equal(STORE_DESK_CARDS.length, 6);
    assert.ok(STORE_DESK_CARDS.every((c) => c.href.startsWith('/app/facilities/store?tab=')));
    assert.ok(STORE_DESK_CARDS.some((c) => c.label === 'Reorder board'));
    assert.ok(STORE_DESK_CARDS.some((c) => c.label === 'Goods in'));
    assert.ok(STORE_DESK_CARDS.some((c) => c.label === 'Issue notes'));
    assert.ok(STORE_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(STORE_DESK_CARDS.map((c) => c.icon)).size, STORE_DESK_CARDS.length);
  });

  it('lists teacher and finance desks with distinct icons', () => {
    assert.equal(TEACHER_DESK_CARDS.length, 6);
    assert.ok(TEACHER_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(TEACHER_DESK_CARDS.map((c) => c.icon)).size, TEACHER_DESK_CARDS.length);
    assert.equal(FORM_CLASS_DESK_CARD.icon, 'students');
    assert.equal(FINANCE_DESK_CARDS.length, 4);
    assert.ok(FINANCE_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(FINANCE_DESK_CARDS.map((c) => c.icon)).size, FINANCE_DESK_CARDS.length);
  });

  it('lists five librarian desk tools', () => {
    assert.equal(LIBRARY_DESK_CARDS.length, 5);
    assert.ok(LIBRARY_DESK_CARDS.every((c) => c.href.startsWith('/app/library/')));
    assert.ok(LIBRARY_DESK_CARDS.every((c) => Boolean(c.icon)));
    assert.equal(new Set(LIBRARY_DESK_CARDS.map((c) => c.icon)).size, LIBRARY_DESK_CARDS.length);
  });
});
