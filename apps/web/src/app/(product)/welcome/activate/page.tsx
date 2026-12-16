import { Suspense } from 'react';
import { BrandMark } from '@myskolos/ui';
import { OwnerActivateForm } from './activate-form';
import '../../auth.css';

export default function OwnerActivatePage() {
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
          <p className="ms-auth-kicker">School owner welcome</p>
          <h2 className="ms-auth-heading">Create your password.</h2>
          <p className="ms-auth-lede">
            You were invited by your MySkolOS platform provider. Set a password for this school only,
            then finish onboarding.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Invite links are single-use and expire in 7 days.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Activate school account</h1>
            <p>Choose a strong password to continue into school setup.</p>
          </header>
          <Suspense fallback={<p>Loading…</p>}>
            <OwnerActivateForm />
          </Suspense>
          <p className="ms-auth-meta">
            Already activated? <a href="/welcome">Sign in</a>
          </p>
        </div>
      </main>
    </div>
  );
}
