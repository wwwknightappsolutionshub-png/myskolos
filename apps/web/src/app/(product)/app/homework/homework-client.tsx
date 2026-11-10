'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type Klass = { classGroupId: string; className: string; academicYearId: string };
type Task = {
  id: string;
  classGroupId: string;
  className: string;
  title: string;
  body: string;
  dueOn: string;
  published: boolean;
  canManage: boolean;
};

export function HomeworkClient({ classes }: { classes: Klass[] }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [classGroupId, setClassGroupId] = useState(classes[0]?.classGroupId ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [editId, setEditId] = useState<string | null>(null);

  async function load() {
    const qs = classGroupId ? `?classGroupId=${encodeURIComponent(classGroupId)}` : '';
    const res = await browserApi(`/homework${qs}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(data.message ?? data.code ?? 'Unable to load homework.');
      return;
    }
    const data = (await res.json()) as { tasks: Task[] };
    setTasks(data.tasks);
  }

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      const qs = classGroupId ? `?classGroupId=${encodeURIComponent(classGroupId)}` : '';
      const res = await browserApi(`/homework${qs}`, { method: 'GET', csrf: false });
      if (cancelled) return;
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Unable to load homework.');
        return;
      }
      const data = (await res.json()) as { tasks: Task[] };
      setTasks(data.tasks);
    }
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [classGroupId]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/homework', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        classGroupId,
        title,
        body: body || undefined,
        dueOn,
        publish: false,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Homework was not saved.');
      return;
    }
    setMessage('Draft saved. Publish when families should see it.');
    setTitle('');
    setBody('');
    await load();
  }

  async function onPatch(e: FormEvent) {
    e.preventDefault();
    if (!editId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/homework/${editId}`, {
      method: 'PATCH',
      csrf: true,
      body: JSON.stringify({ title, body, dueOn }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Homework was not updated.');
      return;
    }
    setMessage('Homework updated.');
    setEditId(null);
    setTitle('');
    setBody('');
    await load();
  }

  async function setPublished(id: string, published: boolean) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/homework/${id}/${published ? 'publish' : 'unpublish'}`, {
      method: 'POST',
      csrf: true,
      body: '{}',
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Status was not changed.');
      return;
    }
    setMessage(
      published
        ? 'Published. Linked families see it on the class homework board.'
        : 'Unpublished. Families no longer see this task.',
    );
    await load();
  }

  if (classes.length === 0) {
    return (
      <DashBoard title="Homework" subtitle="Assigned class only.">
        <p>Homework can be authored only for a class you teach or form-teach.</p>
      </DashBoard>
    );
  }

  return (
    <DashBoard
      title="Homework"
      subtitle="Draft for your assigned class, then publish. Families see published tasks only. Not a file LMS and not AI."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <form className="ms-led-form" onSubmit={(e) => void (editId ? onPatch(e) : onCreate(e))}>
        <h3 className="ms-led-h">{editId ? 'Edit homework' : 'New draft'}</h3>
        <label className="ms-label" htmlFor="hw-class">
          Class
          <select
            id="hw-class"
            className="ms-input"
            value={classGroupId}
            disabled={busy || Boolean(editId)}
            onChange={(e) => setClassGroupId(e.target.value)}
          >
            {classes.map((c) => (
              <option key={c.classGroupId} value={c.classGroupId}>
                {c.className}
              </option>
            ))}
          </select>
        </label>
        <label className="ms-label" htmlFor="hw-title">
          Title
          <input
            id="hw-title"
            className="ms-input"
            value={title}
            required
            minLength={2}
            maxLength={160}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="ms-label" htmlFor="hw-body">
          Instructions
          <textarea
            id="hw-body"
            className="ms-input"
            value={body}
            maxLength={4000}
            rows={4}
            disabled={busy}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <label className="ms-label" htmlFor="hw-due">
          Due
          <input
            id="hw-due"
            className="ms-input"
            type="date"
            value={dueOn}
            required
            disabled={busy}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </label>
        <button type="submit" className="ms-led-primary" disabled={busy}>
          {editId ? 'Save changes' : 'Save draft'}
        </button>
        {editId ? (
          <button
            type="button"
            className="ms-led-secondary"
            disabled={busy}
            onClick={() => {
              setEditId(null);
              setTitle('');
              setBody('');
            }}
          >
            Cancel edit
          </button>
        ) : null}
      </form>
      {tasks.length === 0 ? (
        <p>No homework for this class yet.</p>
      ) : (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Due</th>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td>{t.dueOn}</td>
                  <td>{t.title}</td>
                  <td>{t.published ? 'Published' : 'Draft'}</td>
                  <td>
                    {t.canManage ? (
                      <>
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => {
                            setEditId(t.id);
                            setTitle(t.title);
                            setBody(t.body);
                            setDueOn(t.dueOn);
                            setClassGroupId(t.classGroupId);
                          }}
                        >
                          Edit
                        </button>{' '}
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => void setPublished(t.id, !t.published)}
                        >
                          {t.published ? 'Unpublish' : 'Publish'}
                        </button>
                      </>
                    ) : (
                      'View only'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashBoard>
  );
}
