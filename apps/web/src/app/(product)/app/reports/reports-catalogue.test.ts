import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportCardsFor } from './reports-catalogue';

const ids = (roles: string[]) => reportCardsFor(roles).map((card) => card.id);

describe('report catalogue', () => {
  it('gives a school administrator the existing reports and no custom picker', () => {
    const cards = reportCardsFor(['school_admin']);
    assert.deepEqual(ids(['school_admin']), [
      'recording',
      'academic',
      'report-cards',
      'results',
      'attendance',
      'register',
      'enrolment',
      'students',
      'behaviour',
      'fees',
      'payments',
      'payroll',
      'staff',
      'library',
    ]);
    assert.equal(
      cards.some((card) => /satisfaction|custom|timetable|homework/i.test(card.title)),
      false,
    );
  });

  it('keeps finance, payroll, and behaviour off a teacher card list', () => {
    assert.deepEqual(ids(['teacher']), [
      'recording',
      'academic',
      'report-cards',
      'results',
      'attendance',
      'register',
      'enrolment',
      'students',
      'behaviour',
    ]);
  });

  it('gives finance staff the money pages and nothing academic', () => {
    assert.deepEqual(ids(['bursar']), ['fees', 'payments', 'payroll']);
    assert.deepEqual(ids(['accounts']), ['fees', 'payments', 'payroll']);
  });

  it('limits a health officer to behaviour and a librarian to the library', () => {
    assert.deepEqual(ids(['health_officer']), ['behaviour']);
    assert.deepEqual(ids(['librarian']), ['library']);
  });

  it('gives parents, students, and other staff no hub cards', () => {
    for (const role of ['parent', 'student', 'storekeeper', 'driver', 'house_master']) {
      assert.deepEqual(ids([role]), []);
    }
  });
});
