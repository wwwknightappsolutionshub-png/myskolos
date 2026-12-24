import type { Metadata } from 'next';
import { SiteShell } from '@/marketing-cms/components/SiteShell';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Offline',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <SiteShell quiet>
      <section className="offline-stage" aria-labelledby="offline-heading">
        <div className="offline-panel">
          <svg className="offline-icon" viewBox="0 0 24 24" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 20h.01" />
              <path d="M8.5 16.43a5 5 0 0 1 7 0" />
              <path d="M5 12.86a10 10 0 0 1 5.17-2.69" />
              <path d="M19 12.86a10 10 0 0 0-2.01-1.52" />
              <path d="M2 8.82a15 15 0 0 1 4.18-2.64" />
              <path d="M22 8.82a15 15 0 0 0-11.29-3.76" />
              <path d="m2 2 20 20" />
            </g>
          </svg>
          <h1 id="offline-heading" className="display">
            <span className="offline-awww">Awww,</span>
            <span className="offline-rest">Seems You Are Offline !</span>
          </h1>
          <p className="offline-copy">
            MySkolOS does not keep pupil, fee, or result data for offline use. Reconnect to the
            network, then open this school’s own sign-in address. Another school’s icon will not
            open this workspace.
          </p>
          <div className="offline-actions">
            <a className="btn btn-action" href="/welcome">
              Try sign-in
            </a>
            <a className="btn btn-ghost-ink" href="/">
              Public site
            </a>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
