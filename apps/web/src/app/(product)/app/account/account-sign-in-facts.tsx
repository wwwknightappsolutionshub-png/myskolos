export function AccountSignInFacts({
  email,
  roleLabels,
  mfaEnabled,
}: {
  email: string;
  roleLabels: string;
  mfaEnabled: boolean;
}) {
  return (
    <>
      <dl className="ms-account-dl">
        <div>
          <dt>Email</dt>
          <dd>{email}</dd>
        </div>
        <div>
          <dt>Roles at this school</dt>
          <dd>{roleLabels}</dd>
        </div>
        <div>
          <dt>Authenticator (MFA)</dt>
          <dd>
            <span
              className={
                mfaEnabled ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
              }
            >
              {mfaEnabled ? 'Enrolled' : 'Not enrolled'}
            </span>
          </dd>
        </div>
      </dl>
      <ul className="ms-account-notes">
        <li>
          <a href="/app/security/mfa">Manage authenticator</a> — separate from your password.
        </li>
        <li>This profile does not unlock another school, even if the email matches elsewhere.</li>
      </ul>
    </>
  );
}