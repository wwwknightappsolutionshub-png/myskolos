'use client';

import { useState } from 'react';
import { Alert } from '@myskolos/ui';
import { CtrlCard, CtrlPage, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

export function MessagingRolesClient({ data }: { data: ControlBundle }) {
  const [principal, setPrincipal] = useState<string[]>(data.settings.principalAccountIds);
  const [head, setHead] = useState<string[]>(data.settings.headTeacherAccountIds);
  const [inbox, setInbox] = useState<string[]>(data.settings.inboxOfficerAccountIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  function toggle(list: string[], set: (v: string[]) => void, id: string) {
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({
        principalAccountIds: principal,
        headTeacherAccountIds: head,
        inboxOfficerAccountIds: inbox,
      });
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Messaging"
      detail="Parents can write privately to their child’s form or class teacher, the bursar, the school admin and the school office. Choose who else they can reach. Only the person or office a parent writes to sees the message."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <strong>Principal</strong>
        <p className="ms-ccpg-muted">Parents of JSS and SSS children can write to the principal.</p>
        {data.staff.map((st) => (
          <label key={`p-${st.id}`} className="ms-ccpg-check">
            <input
              type="checkbox"
              checked={principal.includes(st.id)}
              onChange={() => toggle(principal, setPrincipal, st.id)}
            />
            {st.displayName}
            {st.isOwner ? ' (Owner)' : ''}
          </label>
        ))}
      </CtrlCard>
      <CtrlCard>
        <strong>Head teacher</strong>
        <p className="ms-ccpg-muted">Parents of nursery and primary children can write to the head teacher.</p>
        {data.staff.map((st) => (
          <label key={`h-${st.id}`} className="ms-ccpg-check">
            <input
              type="checkbox"
              checked={head.includes(st.id)}
              onChange={() => toggle(head, setHead, st.id)}
            />
            {st.displayName}
            {st.isOwner ? ' (Owner)' : ''}
          </label>
        ))}
      </CtrlCard>
      <CtrlCard>
        <strong>Inbox officers</strong>
        <p className="ms-ccpg-muted">
          They answer messages to the school office and can write to a parent. With none, the owner and
          admins answer the office.
        </p>
        {data.staff.map((st) => (
          <label key={`i-${st.id}`} className="ms-ccpg-check">
            <input
              type="checkbox"
              checked={inbox.includes(st.id)}
              onChange={() => toggle(inbox, setInbox, st.id)}
            />
            {st.displayName}
            {st.isOwner ? ' (Owner)' : ''}
          </label>
        ))}
      </CtrlCard>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void save()}>
        Save messaging roles
      </button>
    </CtrlPage>
  );
}
