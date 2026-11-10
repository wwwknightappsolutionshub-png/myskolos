'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { browserApi } from '@/lib/browser-api';

type Notice = {
  id: string;
  title: string;
  body: string;
  href: string | null;
  kind: string;
  createdAt: string;
  readAt: string | null;
};

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 17h12l-1.2-1.8a6.2 6.2 0 0 1-1-3.4V9.5a4.8 4.8 0 1 0-9.6 0v2.3c0 1.2-.35 2.4-1 3.4L6 17Z"
      />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        d="M10 19a2 2 0 0 0 4 0"
      />
    </svg>
  );
}

/**
 * School-app header bell — polls in-app notifications (including chat_message pushes).
 * Device push vendors remain deferred (COM-02 / OD-09); this is the in-app recipient surface.
 */
export function NotificationBell() {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const res = await browserApi('/notifications', { method: 'GET', csrf: false });
      if (!res.ok) {
        setLoadError(true);
        return;
      }
      const data = (await res.json()) as {
        notifications?: Notice[];
        unread?: number;
      };
      setItems((data.notifications ?? []).slice(0, 12));
      setUnread(data.unread ?? 0);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 25_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function markRead(id: string) {
    await browserApi(`/notifications/${id}/read`, { method: 'PATCH', body: '{}' });
    void load();
  }

  return (
    <div className="ms-school-notify" ref={rootRef}>
      <button
        type="button"
        className="ms-school-notify-btn"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
      >
        <BellIcon />
        {unread > 0 ? (
          <span className="ms-school-notify-dot" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div id={panelId} className="ms-school-notify-panel" role="region" aria-label="Notifications">
          <div className="ms-school-notify-head">
            <strong>Notifications</strong>
            <button type="button" className="ms-linkish" onClick={() => void load()}>
              Refresh
            </button>
          </div>
          {loadError ? (
            <p className="ms-school-notify-empty">Could not load notifications.</p>
          ) : items.length === 0 ? (
            <p className="ms-school-notify-empty">No notifications yet.</p>
          ) : (
            <ul className="ms-school-notify-list">
              {items.map((n) => (
                <li key={n.id} data-unread={n.readAt ? 'false' : 'true'}>
                  <a
                    href={n.href || '/app/notifications'}
                    onClick={() => {
                      setOpen(false);
                      if (!n.readAt) void markRead(n.id);
                    }}
                  >
                    <span>
                      {n.kind === 'chat_message' ? 'Message · ' : ''}
                      {n.title}
                    </span>
                    <span>{n.body}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <a
            className="ms-school-notify-foot"
            href="/app/notifications"
            onClick={() => setOpen(false)}
          >
            Open notification inbox
          </a>
        </div>
      ) : null}
    </div>
  );
}
