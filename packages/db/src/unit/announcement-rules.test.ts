import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_STATUSES,
  viewerCanSeeAnnouncement,
  type Announcement,
  type AnnouncementViewer,
} from '../announcements.js';

function ann(partial: Partial<Announcement>): Announcement {
  return {
    id: 'a',
    announcementNumber: 'ANN-2026-0001',
    title: 'Note',
    body: 'Body',
    status: 'published',
    audienceType: 'school',
    classGroupId: null,
    className: null,
    publishedAt: '2026-10-26T00:00:00.000Z',
    archivedAt: null,
    expiresAt: null,
    urgent: false,
    emailFamilies: false,
    showOnWebsite: false,
    ...partial,
  };
}

const parent: AnnouncementViewer = {
  accountId: 'p',
  roles: ['parent'],
  staffProfileId: null,
  studentId: null,
  guardianId: 'g1',
  classGroupIds: ['c1'],
};

const student: AnnouncementViewer = {
  accountId: 's',
  roles: ['student'],
  staffProfileId: null,
  studentId: 'st1',
  guardianId: null,
  classGroupIds: ['c1'],
};

const teacher: AnnouncementViewer = {
  accountId: 't',
  roles: ['teacher'],
  staffProfileId: 'sf1',
  studentId: null,
  guardianId: null,
  classGroupIds: ['c1'],
};

test('announcement lifecycle and audience values are engineering defaults', () => {
  assert.deepEqual([...ANNOUNCEMENT_STATUSES], ['draft', 'published', 'archived']);
  assert.deepEqual(
    [...ANNOUNCEMENT_AUDIENCES],
    ['school', 'staff', 'students', 'guardians', 'class'],
  );
});

test('drafts and archived items stay hidden from ordinary recipients', () => {
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ status: 'draft' })), false);
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ status: 'archived' })), false);
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ status: 'published' })), true);
});

test('audience isolation uses verified links, not a client recipient list', () => {
  assert.equal(viewerCanSeeAnnouncement(teacher, ann({ audienceType: 'staff' })), true);
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ audienceType: 'staff' })), false);
  assert.equal(viewerCanSeeAnnouncement(student, ann({ audienceType: 'students' })), true);
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ audienceType: 'students' })), false);
  assert.equal(viewerCanSeeAnnouncement(parent, ann({ audienceType: 'guardians' })), true);
  assert.equal(
    viewerCanSeeAnnouncement(student, ann({ audienceType: 'class', classGroupId: 'c1' })),
    true,
  );
  assert.equal(
    viewerCanSeeAnnouncement(student, ann({ audienceType: 'class', classGroupId: 'c2' })),
    false,
  );
});
