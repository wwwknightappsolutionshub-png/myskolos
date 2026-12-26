'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type Ticket = {
  id: string;
  ticketRef: string;
  tenantId: string | null;
  tenantSlug: string | null;
  subject: string;
  status: string;
  priority: string;
  lastActivityAt: string;
  messages?: { id: string; body: string; authorKind: string; createdAt: string }[];
};

type KbArticle = {
  id: string;
  slug: string;
  title: string;
  body: string;
  audience: string;
  status: string;
};

type Faq = {
  id: string;
  question: string;
  answer: string;
  audience: string;
  status: string;
};

export function SupportDeskPanel() {
  const [tab, setTab] = useState<'tickets' | 'kb' | 'faqs'>('tickets');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTickets = useCallback(async () => {
    const data = await ccGet<{ tickets: Ticket[] }>('/support/tickets');
    setTickets(data.tickets);
  }, []);

  const loadKb = useCallback(async () => {
    const data = await ccGet<{ articles: KbArticle[] }>('/support/kb');
    setArticles(data.articles);
  }, []);

  const loadFaqs = useCallback(async () => {
    const data = await ccGet<{ faqs: Faq[] }>('/support/faqs');
    setFaqs(data.faqs);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadTickets(), loadKb(), loadFaqs()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load help desk');
    } finally {
      setLoading(false);
    }
  }, [loadTickets, loadKb, loadFaqs]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openTicket(id: string) {
    setError(null);
    try {
      const data = await ccGet<{ ticket: Ticket }>(`/support/tickets/${id}`);
      setSelected(data.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open ticket');
    }
  }

  async function onCreateTicket(fd: FormData) {
    setError(null);
    try {
      await ccPost('/support/tickets', {
        subject: fd.get('subject'),
        body: fd.get('body'),
        tenantId: fd.get('tenantId') || null,
        priority: fd.get('priority') || 'normal',
      }, 201);
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    }
  }

  async function onReply(body: string, ticketId: string) {
    setError(null);
    try {
      await ccPost(`/support/tickets/${ticketId}/messages`, { body }, 201);
      await openTicket(ticketId);
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply failed');
    }
  }

  async function onStatus(ticketId: string, status: string) {
    setError(null);
    try {
      await ccPost(`/support/tickets/${ticketId}/status`, { status });
      await openTicket(ticketId);
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  async function onKb(fd: FormData) {
    setError(null);
    try {
      await ccPost('/support/kb', {
        slug: fd.get('slug'),
        title: fd.get('title'),
        body: fd.get('body'),
        status: fd.get('status') || 'draft',
        audience: 'school_admin',
      });
      await loadKb();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KB save failed');
    }
  }

  async function onFaq(fd: FormData) {
    setError(null);
    try {
      await ccPost('/support/faqs', {
        question: fd.get('question'),
        answer: fd.get('answer'),
        status: fd.get('status') || 'draft',
        audience: 'school_admin',
      });
      await loadFaqs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'FAQ save failed');
    }
  }

  if (loading) return <p className="text-sm text-muted">Loading help desk…</p>;

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex gap-2 flex-wrap">
        {(['tickets', 'kb', 'faqs'] as const).map((id) => (
          <Button key={id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>
            {id === 'tickets' ? 'Tickets' : id === 'kb' ? 'Knowledge base' : 'FAQs'}
          </Button>
        ))}
        <Button variant="secondary" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {tab === 'tickets' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-border p-4 flex flex-col gap-3">
            <h2 className="font-display text-lg">Open tickets</h2>
            <ul className="divide-y divide-border text-sm max-h-80 overflow-auto">
              {tickets.length === 0 ? (
                <li className="py-2 text-muted">No tickets yet.</li>
              ) : (
                tickets.map((t) => (
                  <li key={t.id} className="py-2">
                    <button
                      type="button"
                      className="text-left w-full hover:text-brand"
                      onClick={() => void openTicket(t.id)}
                    >
                      <span className="font-medium">{t.ticketRef}</span> — {t.subject}
                      <span className="block text-muted text-xs">
                        {t.status} · {t.tenantSlug ?? 'platform'} ·{' '}
                        {t.lastActivityAt ? t.lastActivityAt.slice(0, 10) : '—'}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
            <form
              className="ms-plat-support-ticket-form ms-plat-crud-create-form border-t border-border pt-3"
              action={(fd) => void onCreateTicket(fd)}
            >
              <h3 className="ms-plat-support-ticket-form-title">New ticket</h3>
              <div className="ms-plat-form-grid ms-plat-form-grid--stacked">
                <TextField name="subject" label="Subject" required />
                <TextField name="tenantId" label="Tenant ID (optional)" />
                <div className="ms-field">
                  <span className="ms-label" id="support-ticket-body-label">
                    Message
                  </span>
                  <textarea
                    name="body"
                    required
                    rows={3}
                    className="ms-input"
                    aria-labelledby="support-ticket-body-label"
                  />
                </div>
                <div className="ms-field">
                  <span className="ms-label" id="support-ticket-priority-label">
                    Priority
                  </span>
                  <SelectMenu
                    name="priority"
                    defaultValue="normal"
                    aria-labelledby="support-ticket-priority-label"
                    options={[
                      { value: 'normal', label: 'Normal' },
                      { value: 'low', label: 'Low' },
                      { value: 'high', label: 'High' },
                      { value: 'urgent', label: 'Urgent' },
                    ]}
                  />
                </div>
              </div>
              <div className="ms-plat-form-actions ms-plat-form-actions--compact">
                <Button type="submit" variant="primary">
                  Create
                </Button>
              </div>
            </form>
          </section>
          <section className="rounded-lg border border-border p-4 flex flex-col gap-3">
            <h2 className="font-display text-lg">Ticket detail</h2>
            {!selected ? (
              <p className="text-sm text-muted">Select a ticket to view thread.</p>
            ) : (
              <>
                <p className="text-sm">
                  <strong>{selected.ticketRef}</strong> — {selected.subject} ({selected.status})
                </p>
                <ul className="text-sm max-h-48 overflow-auto flex flex-col gap-2">
                  {(selected.messages ?? []).map((m) => (
                    <li key={m.id} className="rounded bg-surface-raised p-2">
                      <span className="text-xs text-muted">{m.authorKind}</span>
                      <p>{m.body}</p>
                    </li>
                  ))}
                </ul>
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    void onReply(String(fd.get('body') ?? ''), selected.id);
                    e.currentTarget.reset();
                  }}
                >
                  <label className="ms-label">
                    Reply
                    <textarea name="body" required rows={2} className="ms-input w-full" />
                  </label>
                  <Button type="submit" variant="primary">
                    Send reply
                  </Button>
                </form>
                <div className="flex flex-wrap gap-2">
                  {['in_progress', 'waiting_school', 'resolved', 'closed'].map((st) => (
                    <Button key={st} variant="secondary" onClick={() => void onStatus(selected.id, st)}>
                      Mark {st.replace('_', ' ')}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'kb' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-border p-4">
            <h2 className="font-display text-lg mb-2">Articles</h2>
            <ul className="text-sm divide-y divide-border">
              {articles.map((a) => (
                <li key={a.id} className="py-2">
                  <strong>{a.title}</strong> ({a.status}) — {a.slug}
                </li>
              ))}
            </ul>
          </section>
          <form className="rounded-lg border border-border p-4 flex flex-col gap-2" action={(fd) => void onKb(fd)}>
            <h2 className="font-display text-lg">Publish article</h2>
            <TextField name="slug" label="Slug (a-z, hyphens)" required />
            <TextField name="title" label="Title" required />
            <label className="ms-label">
              Body
              <textarea name="body" required rows={4} className="ms-input w-full" />
            </label>
            <SelectMenu name="status" className="rounded border border-border px-2 py-1 text-sm" options={[{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }]} />
            <Button type="submit" variant="primary">
              Save article
            </Button>
          </form>
        </div>
      ) : null}

      {tab === 'faqs' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-border p-4">
            <h2 className="font-display text-lg mb-2">FAQs</h2>
            <ul className="text-sm divide-y divide-border">
              {faqs.map((f) => (
                <li key={f.id} className="py-2">
                  <strong>{f.question}</strong> ({f.status})
                </li>
              ))}
            </ul>
          </section>
          <form className="rounded-lg border border-border p-4 flex flex-col gap-2" action={(fd) => void onFaq(fd)}>
            <h2 className="font-display text-lg">Add FAQ</h2>
            <TextField name="question" label="Question" required />
            <label className="ms-label">
              Answer
              <textarea name="answer" required rows={3} className="ms-input w-full" />
            </label>
            <SelectMenu name="status" className="rounded border border-border px-2 py-1 text-sm" options={[{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }]} />
            <Button type="submit" variant="primary">
              Save FAQ
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}