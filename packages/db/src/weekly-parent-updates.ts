import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { createInAppNotification } from './messaging.js';
import { accountHasRole } from './school-setup.js';
import { getSchoolControlSettings } from './school-control.js';

export type WeeklyNoteFacts = {
  absences: number;
  lates: number;
  newResults: number;
};

export type WeeklyParentNote = {
  id: string;
  weekStart: string;
  weekEnd: string;
  body: string;
  absences: number;
  lates: number;
  newResults: number;
  sentAt: string;
  recipientCount: number;
};

export type WeeklyNoteEmail = {
  to: string;
  subject: string;
  text: string;
};

export type WeeklyRunResult = {
  weekStart: string;
  weekEnd: string;
  created: number;
  skippedDuplicate: number;
  skippedNoParent: number;
  emails: WeeklyNoteEmail[];
};

const LAGOS = 'Africa/Lagos';

function isoDateFromUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
}

function lagosCalendarDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LAGOS,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Previous Mon–Sun in Africa/Lagos, the week Monday morning reports on. */
export function previousCalendarWeek(
  now: Date = new Date(),
  timeZone = LAGOS,
): { weekStart: string; weekEnd: string } {
  const dateStr =
    timeZone === LAGOS
      ? lagosCalendarDate(now)
      : new Intl.DateTimeFormat('en-CA', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(now);
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcNoon = Date.UTC(y!, m! - 1, d!, 12, 0, 0);
  const weekday = new Date(utcNoon).getUTCDay();
  const daysFromMonday = (weekday + 6) % 7;
  const thisMonday = utcNoon - daysFromMonday * 86_400_000;
  const prevMonday = thisMonday - 7 * 86_400_000;
  const prevSunday = thisMonday - 86_400_000;
  return { weekStart: isoDateFromUtcMs(prevMonday), weekEnd: isoDateFromUtcMs(prevSunday) };
}

export function isMondayInLagos(now: Date = new Date()): boolean {
  const weekday = new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS,
    weekday: 'short',
  }).format(now);
  return weekday === 'Mon';
}

/**
 * Factual digest only. Never includes a pupil name or a pass/fail judgement.
 */
export function composeWeeklyParentNote(facts: WeeklyNoteFacts): string | null {
  const absences = Math.max(0, Math.floor(facts.absences));
  const lates = Math.max(0, Math.floor(facts.lates));
  const newResults = Math.max(0, Math.floor(facts.newResults));
  if (absences === 0 && lates === 0 && newResults === 0) return null;
  const bits: string[] = [];
  if (absences > 0) {
    bits.push(
      `Attendance records show ${absences} absence${absences === 1 ? '' : 's'} this week.`,
    );
  }
  if (lates > 0) {
    bits.push(`Attendance records show ${lates} late mark${lates === 1 ? '' : 's'} this week.`);
  }
  if (newResults > 0) {
    bits.push(
      newResults === 1
        ? 'A new result was recorded this week.'
        : `${newResults} new results were recorded this week.`,
    );
  }
  bits.push('This note uses attendance and scores only.');
  return bits.join(' ');
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

export async function listWeeklyParentNotes(
  client: PoolClient,
  accountId: string,
  limit = 40,
): Promise<{ enabled: boolean; weekStart: string; weekEnd: string; notes: WeeklyParentNote[] }> {
  await requireAdmin(client, accountId);
  const settings = await getSchoolControlSettings(client);
  const week = previousCalendarWeek();
  const cap = Math.min(100, Math.max(1, limit));
  const rows = await client.query<{
    id: string;
    week_start: Date;
    week_end: Date;
    body: string;
    absences: number;
    lates: number;
    new_results: number;
    sent_at: Date;
    recipient_count: string;
  }>(
    `SELECT n.id, n.week_start, n.week_end, n.body, n.absences, n.lates, n.new_results, n.sent_at,
            (SELECT count(*)::text FROM weekly_parent_note_recipients r WHERE r.note_id = n.id) AS recipient_count
     FROM weekly_parent_notes n
     ORDER BY n.sent_at DESC
     LIMIT $1`,
    [cap],
  );
  return {
    enabled: settings.weeklyUpdatesEnabled,
    weekStart: week.weekStart,
    weekEnd: week.weekEnd,
    notes: rows.rows.map((r) => ({
      id: String(r.id),
      weekStart:
        r.week_start instanceof Date
          ? r.week_start.toISOString().slice(0, 10)
          : String(r.week_start).slice(0, 10),
      weekEnd:
        r.week_end instanceof Date
          ? r.week_end.toISOString().slice(0, 10)
          : String(r.week_end).slice(0, 10),
      body: String(r.body),
      absences: Number(r.absences),
      lates: Number(r.lates),
      newResults: Number(r.new_results),
      sentAt: new Date(r.sent_at).toISOString(),
      recipientCount: Number(r.recipient_count),
    })),
  };
}

type Candidate = {
  studentId: string;
  absences: number;
  lates: number;
  newResults: number;
};

type GuardianRow = {
  studentId: string;
  guardianId: string;
  email: string | null;
  accountId: string | null;
};

async function loadCandidates(
  client: PoolClient,
  weekStart: string,
  weekEnd: string,
): Promise<Candidate[]> {
  const attendance = await client.query<{
    student_id: string;
    absences: string;
    lates: string;
  }>(
    `SELECT r.student_id,
            count(*) FILTER (WHERE r.status = 'absent')::text AS absences,
            count(*) FILTER (WHERE r.status = 'late')::text AS lates
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     WHERE s.session_date BETWEEN $1::date AND $2::date
     GROUP BY r.student_id`,
    [weekStart, weekEnd],
  );
  const scores = await client.query<{ student_id: string; new_results: string }>(
    `SELECT student_id, count(*)::text AS new_results
     FROM assessment_scores
     WHERE updated_at >= ($1::date AT TIME ZONE 'Africa/Lagos')
       AND updated_at < (($2::date + 1) AT TIME ZONE 'Africa/Lagos')
     GROUP BY student_id`,
    [weekStart, weekEnd],
  );
  const map = new Map<string, Candidate>();
  for (const row of attendance.rows) {
    map.set(String(row.student_id), {
      studentId: String(row.student_id),
      absences: Number(row.absences),
      lates: Number(row.lates),
      newResults: 0,
    });
  }
  for (const row of scores.rows) {
    const id = String(row.student_id);
    const current = map.get(id) ?? { studentId: id, absences: 0, lates: 0, newResults: 0 };
    current.newResults = Number(row.new_results);
    map.set(id, current);
  }
  return [...map.values()].filter((c) => c.absences > 0 || c.lates > 0 || c.newResults > 0);
}

async function loadGuardians(client: PoolClient, studentIds: string[]): Promise<GuardianRow[]> {
  if (studentIds.length === 0) return [];
  const rows = await client.query<{
    student_id: string;
    guardian_id: string;
    email: string | null;
    account_id: string | null;
    account_email: string | null;
  }>(
    `SELECT l.student_id, g.id AS guardian_id, g.email, g.account_id, a.email_normalized AS account_email
     FROM student_guardian_links l
     JOIN guardians g ON g.id = l.guardian_id
     LEFT JOIN school_accounts a ON a.id = g.account_id AND a.status = 'active'
     WHERE l.student_id = ANY($1::uuid[])`,
    [studentIds],
  );
  return rows.rows.map((r) => {
    const email = (r.account_email || r.email || '').trim().toLowerCase() || null;
    return {
      studentId: String(r.student_id),
      guardianId: String(r.guardian_id),
      email,
      accountId: r.account_id ? String(r.account_id) : null,
    };
  });
}

export async function runWeeklyParentUpdates(
  client: PoolClient,
  actorAccountId: string | null,
  now: Date = new Date(),
): Promise<WeeklyRunResult> {
  if (actorAccountId) await requireAdmin(client, actorAccountId);
  const settings = await getSchoolControlSettings(client);
  if (!settings.weeklyUpdatesEnabled) {
    throw new TenantAccessError('WEEKLY_UPDATES_OFF', 'Weekly parent updates are switched off');
  }
  const { weekStart, weekEnd } = previousCalendarWeek(now);
  const candidates = await loadCandidates(client, weekStart, weekEnd);
  const guardians = await loadGuardians(
    client,
    candidates.map((c) => c.studentId),
  );
  const byStudent = new Map<string, GuardianRow[]>();
  for (const g of guardians) {
    const list = byStudent.get(g.studentId) ?? [];
    list.push(g);
    byStudent.set(g.studentId, list);
  }

  let created = 0;
  let skippedDuplicate = 0;
  let skippedNoParent = 0;
  const emails: WeeklyNoteEmail[] = [];

  for (const candidate of candidates) {
    const body = composeWeeklyParentNote(candidate);
    if (!body) continue;
    const parents = byStudent.get(candidate.studentId) ?? [];
    if (parents.length === 0) {
      skippedNoParent += 1;
      continue;
    }
    const noteId = newId();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO weekly_parent_notes (
         id, student_id, week_start, week_end, body, absences, lates, new_results
       ) VALUES ($1,$2,$3::date,$4::date,$5,$6,$7,$8)
       ON CONFLICT (student_id, week_start) DO NOTHING
       RETURNING id`,
      [
        noteId,
        candidate.studentId,
        weekStart,
        weekEnd,
        body,
        candidate.absences,
        candidate.lates,
        candidate.newResults,
      ],
    );
    if (!inserted.rows[0]) {
      skippedDuplicate += 1;
      continue;
    }
    created += 1;
    for (const parent of parents) {
      let portalStatus: 'sent' | 'skipped_no_portal' | 'failed' = 'skipped_no_portal';
      if (parent.accountId) {
        try {
          await createInAppNotification(client, {
            accountId: parent.accountId,
            kind: 'system',
            title: 'Weekly school update',
            body,
            href: '/app/notifications',
            sourceType: 'weekly_parent_note',
            sourceId: noteId,
          });
          portalStatus = 'sent';
        } catch {
          portalStatus = 'failed';
        }
      }
      const emailStatus = parent.email ? 'queued' : 'skipped_no_email';
      await client.query(
        `INSERT INTO weekly_parent_note_recipients (
           id, note_id, guardian_id, portal_account_id, email, portal_status, email_status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          newId(),
          noteId,
          parent.guardianId,
          parent.accountId,
          parent.email,
          portalStatus,
          emailStatus,
        ],
      );
      if (parent.email) {
        emails.push({
          to: parent.email,
          subject: 'Weekly school update',
          text: body,
        });
      }
    }
  }

  if (actorAccountId) {
    const runId = newId();
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'weekly_parent_updates.run','weekly_parent_notes',$3,$4)`,
      [newId(), actorAccountId, runId, `created ${created} weekly parent notes for ${weekStart}`],
    );
  }

  return { weekStart, weekEnd, created, skippedDuplicate, skippedNoParent, emails };
}
