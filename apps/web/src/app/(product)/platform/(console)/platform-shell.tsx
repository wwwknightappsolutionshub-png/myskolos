'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { BrandMark } from '@myskolos/ui';
import { PlatformSessionBar } from './session-bar';

const STORAGE_KEY = 'myskolos.platform.navExpanded';

/**
 * Platform Control Centre frame — expandable sidebar + main column.
 * Expansion preference is remembered locally (no server secret).
 */
export function PlatformShell({
  nav,
  sessionEmail,
  sessionAccountId,
  sessionMfaEnabled,
  children,
}: {
  nav: ReactNode;
  sessionEmail: string | null;
  sessionAccountId: string;
  sessionMfaEnabled: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === '0') setExpanded(false);
      if (raw === '1') setExpanded(true);
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, expanded ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [expanded, ready]);

  return (
    <div
      className={
        expanded
          ? 'ms-shell ms-shell--platform ms-shell--platform-enterprise'
          : 'ms-shell ms-shell--platform ms-shell--platform-enterprise ms-shell--platform-collapsed'
      }
      data-nav-expanded={expanded ? 'true' : 'false'}
    >
      <a className="ms-skip" href="#main">
        Skip to content
      </a>
      <aside className="ms-nav ms-plat-nav-aside" aria-label="Platform administration">
        <div className="ms-plat-nav-top">
          <div className="ms-display ms-nav-brand">
            <span className="ms-nav-mark" aria-hidden="true">
              <BrandMark size={32} />
            </span>
            <span className="ms-nav-brand-text">MySkolOS</span>
          </div>
          <button
            type="button"
            className="ms-plat-nav-collapse"
            aria-expanded={expanded}
            aria-controls="platform-nav-scroll"
            title={expanded ? 'Collapse navigation' : 'Expand navigation'}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className="ms-plat-nav-collapse-icon" aria-hidden="true">
              {expanded ? '‹' : '›'}
            </span>
            <span className="ms-nav-label">{expanded ? 'Collapse' : 'Expand'}</span>
          </button>
        </div>
        <p className="ms-nav-kicker">Control Centre</p>
        <div id="platform-nav-scroll" className="ms-plat-nav-scroll">
          {nav}
        </div>
      </aside>
      <main id="main" className="ms-main" tabIndex={-1}>
        <PlatformSessionBar
          email={sessionEmail}
          accountId={sessionAccountId}
          mfaEnabled={sessionMfaEnabled}
        />
        {children}
      </main>
    </div>
  );
}
