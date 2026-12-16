import { Suspense } from 'react';
import { BrandMark } from '@myskolos/ui';
import { PasswordResetForm } from './reset-form';
import '../../auth.css';

export default function PasswordResetPage() {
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
          <p className="ms-auth-kicker">Password reset</p>
          <h2 className="ms-auth-heading">Choose a new password.</h2>
          <p className="ms-auth-lede">
            Use the reset token from your email or lab outbox, then set a password only for this
            school account.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Reset links are single-use and expire.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Reset password</h1>
            <p>Request an email link, or finish with the token from your message.</p>
          </header>
          <Suspense fallback={<p>Loading…</p>}>
            <PasswordResetForm />
          </Suspense>
          <p className="ms-auth-meta">
            <a href="/welcome">Back to sign in</a>
          </p>
        </div>
      </main>
    </div>
  );
}
