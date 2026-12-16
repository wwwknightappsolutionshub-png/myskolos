import { headers } from 'next/headers';
import { BrandMark } from '@myskolos/ui';
import { LoginForm } from './login-form';
import { PLATFORM_SIGN_IN_PATH, SCHOOL_SIGN_IN_RESET_PATH } from '@/lib/auth-surface';
import { hostnameFromHostHeader, isBareLoopbackHost } from '@/lib/school-login-host';
import '../auth.css';

export default async function LoginPage() {
  const hostname = hostnameFromHostHeader((await headers()).get('host'));
  const loopbackHost = isBareLoopbackHost(hostname);

  return (
    <div className="ms-auth">
      <a className="ms-skip" href="#main">
        Skip to content
      </a>

      <aside className="ms-auth-brand" aria-hidden="false">
        <div className="ms-auth-brand-top">
          <a className="ms-auth-logo" href="/">
            <span className="ms-auth-mark" aria-hidden="true">
              <BrandMark size={40} />
            </span>
            <span className="ms-auth-logo-name">MySkolOS</span>
          </a>
        </div>
        <div className="ms-auth-brand-copy">
          <p className="ms-auth-kicker">School sign-in</p>
          <h2 className="ms-auth-heading">One school. One clear record.</h2>
          <p className="ms-auth-lede">
            Admissions, classwork, fees and families — kept on your school&apos;s own space, not
            mixed with another campus.
          </p>
        </div>
        <p className="ms-auth-brand-foot">Accounts stay school-local. Sessions do not cross hosts.</p>
      </aside>

      <main id="main" className="ms-auth-panel" tabIndex={-1}>
        <div className="ms-auth-panel-inner">
          <header className="ms-auth-panel-header">
            <h1>Sign in</h1>
            {loopbackHost ? (
              <p>
                This address (<strong>127.0.0.1</strong>) cannot pick a school. Open the school host
                URL instead.
              </p>
            ) : (
              <p>
                Use the email and password for <strong>{hostname || 'this school host'}</strong>.
              </p>
            )}
          </header>
          <LoginForm loopbackHost={loopbackHost} schoolHost={hostname} />
          <p className="ms-auth-meta">
            <a href={SCHOOL_SIGN_IN_RESET_PATH}>Reset password</a>
            {' · '}
            <a href={PLATFORM_SIGN_IN_PATH}>Platform operator sign-in</a>
            {' · '}
            <a href="/">Back to home</a>
          </p>
        </div>
      </main>
    </div>
  );
}
