import { BrandMark } from '@myskolos/ui';
import { MagicConsumeClient } from './magic-consume-client';
import '../../auth.css';

export default function MagicLinkPage() {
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
          <p className="ms-auth-kicker">Email link</p>
          <h2 className="ms-auth-heading">Finish signing in.</h2>
          <p className="ms-auth-lede">
            The link confirms your inbox. Your authenticator still protects the school account when
            MFA is on.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Links expire after 15 minutes and work once.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Continue sign-in</h1>
            <p>Confirming your email link…</p>
          </header>
          <MagicConsumeClient />
          <p className="ms-auth-meta">
            <a href="/welcome">Back to sign in</a>
          </p>
        </div>
      </main>
    </div>
  );
}
