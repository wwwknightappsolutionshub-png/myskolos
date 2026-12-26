import { Suspense } from 'react';
import { BrandMark } from '@myskolos/ui';
import { PlatformPasswordResetForm } from './platform-reset-form';
import '../../../auth.css';
import { PLATFORM_WELCOME_PATH } from '@/lib/auth-surface';

export default function PlatformPasswordResetPage() {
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
          <p className="ms-auth-kicker">Platform</p>
          <h2 className="ms-auth-heading">Reset your password.</h2>
          <p className="ms-auth-lede">
            Platform accounts are separate from school sign-in. Links are single-use and expire; MFA
            stays enabled after you reset.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Use Platform → Email delivery to verify outbound mail.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Forgot password</h1>
            <p>Request a reset link, or finish with the token from your email.</p>
          </header>
          <Suspense fallback={<p>Loading…</p>}>
            <PlatformPasswordResetForm />
          </Suspense>
          <p className="ms-auth-meta">
            <a href={PLATFORM_WELCOME_PATH}>Back to platform sign-in</a>
          </p>
        </div>
      </main>
    </div>
  );
}