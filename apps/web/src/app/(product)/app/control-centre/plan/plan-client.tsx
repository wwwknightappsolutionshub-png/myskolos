'use client';

import { CtrlCard, CtrlPage } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

const EXTRAS = [
  'Your logo and colours on report cards',
  'AI drafts of report card comments',
  'Class positions and cumulative results on report cards',
  'AI drafts of marking feedback',
];

export function PlanClient({ data }: { data: ControlBundle }) {
  const seats = data.plan.seatsLimit || 100;
  const used = data.enrolled;
  const pct = Math.min(100, Math.round((used / seats) * 1000) / 10);
  return (
    <CtrlPage title="Plan" detail="Your school’s plan and how many students it covers.">
      <CtrlCard>
        <div className="ms-ccpg-row">
          <strong>{data.plan.name}</strong>
          <span>
            {used} of {seats} students
          </span>
        </div>
        <div className="ms-ccpg-meter" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </div>
        <p>
          Your school has {used} of the {seats} students its {data.plan.name} covers.
        </p>
        <p className="ms-ccpg-muted">
          Students who have withdrawn or graduated don’t count. To change your plan, contact the
          MySkolOS team.
        </p>
      </CtrlCard>
      <h2 className="ms-ccpg-h2">Paid-plan extras</h2>
      <CtrlCard>
        <ul className="ms-ccpg-list">
          {EXTRAS.map((item) => (
            <li key={item}>
              <span>{item}</span>
              <em>Free during early access</em>
            </li>
          ))}
        </ul>
      </CtrlCard>
      <p className="ms-ccpg-muted">Every plan gets printable report cards with scores, grades and comments.</p>
      <h2 className="ms-ccpg-h2">Announcement emails</h2>
      <p>
        Your {data.plan.name} can email up to {data.plan.announcementEmailDailyCap} announcement emails
        a day. Past that, the rest are not sent, and the announcement says how many.
      </p>
    </CtrlPage>
  );
}
