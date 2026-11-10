import { Suspense } from 'react';
import type { Metadata } from 'next';
import { BrandMark } from '@myskolos/ui';
import '../../../login/auth.css';
import { StaffInviteAcceptForm } from './accept-form';

export const metadata: Metadata = {
  title: 'Staff invitation',
  robots: { index: false, follow: false },
};

export default async function StaffInviteAcceptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <div className="ms-auth">
      <a className="ms-skip" href="#main">
        Skip to content
      </a>
      <aside className="ms-auth-brand">
        <div className="ms-auth-brand-top">
          <a className="ms-auth-logo" href="/">
            <span className="ms-auth-mark" aria-hidden="true">
              <BrandMark size={40} />
            </span>
            <span className="ms-auth-logo-name">MySkolOS</span>
          </a>
        </div>
        <div className="ms-auth-brand-copy">
          <p className="ms-auth-kicker">Staff invitation</p>
          <h2 className="ms-auth-heading">Set your password.</h2>
          <p className="ms-auth-lede">
            You were invited to join this school. Create a password for this school only. The link
            is single-use and expires in 7 days.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Do not reuse a password from another school or service.</p>
      </aside>
      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Join this school</h1>
            <p>Choose a strong password to activate your staff account.</p>
          </header>
          <Suspense fallback={<p>Loading…</p>}>
            <StaffInviteAcceptForm token={token} />
          </Suspense>
          <p className="ms-auth-meta">
            Already activated? <a href="/login">Sign in</a>
          </p>
        </div>
      </main>
    </div>
  );
}
