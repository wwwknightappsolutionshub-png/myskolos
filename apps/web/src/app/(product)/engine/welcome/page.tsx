import { Suspense } from 'react';
import { BrandMark } from '@myskolos/ui';
import { PlatformLoginForm } from './login-form';
import '../../auth.css';

export default function PlatformLoginPage() {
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
          <h2 className="ms-auth-heading">Operate the control plane.</h2>
          <p className="ms-auth-lede">
            Platform sign-in is separate from school accounts. Multi-factor authentication is
            required.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Support access to school data still needs an explicit grant.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Platform sign-in</h1>
            <p>Sign in with your platform administrator account.</p>
          </header>
          <Suspense fallback={<p>Loading…</p>}>
            <PlatformLoginForm />
          </Suspense>
          <p className="ms-auth-meta">
            <a href="http://accept-a.lab.localhost:3000/welcome">School A sign-in</a>
            {' · '}
            <a href="/">Back to home</a>
          </p>
        </div>
      </main>
    </div>
  );
}
