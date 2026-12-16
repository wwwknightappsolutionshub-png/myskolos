'use client';

import { useId, useState, type InputHTMLAttributes } from 'react';

function EyeIcon({ hidden }: { hidden: boolean }) {
  if (hidden) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden focusable="false">
        <path
          fill="currentColor"
          d="M12 5c-7 0-10 7-10 7s3 7 10 7 10-7 10-7-3-7-10-7Zm0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10Z"
        />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden focusable="false">
      <path
        fill="currentColor"
        d="M2 4.27 3.28 3 21 20.72 19.73 22l-3.1-3.1A11.8 11.8 0 0 1 12 19c-7 0-10-7-10-7a18.6 18.6 0 0 1 5.06-4.68L2 4.27ZM12 5c2.4 0 4.4.7 6 1.78l-1.46 1.46A8.2 8.2 0 0 0 12 7c-5 0-8 5-8 5a13.2 13.2 0 0 0 2.91 3.48L5.12 14.1C3.73 12.7 2 10.5 2 10.5s3-7 10-7c1.1 0 2.1.2 3 .54L12.9 6.4A10.8 10.8 0 0 0 12 5Zm0 14c7 0 10-7 10-7a18.5 18.5 0 0 0-4.12-4.58l-1.77 1.77A5 5 0 0 1 12 17c-3 0-5.5-2.5-5.5-5.5 0-.7.13-1.36.37-1.97L5.3 7.82C3.9 9.28 2 12 2 12s3 7 10 7Z"
      />
    </svg>
  );
}

export function PasswordField({
  label,
  id,
  hint,
  error,
  className,
  name,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  id?: string;
  hint?: string;
  error?: string;
}) {
  const reactId = useId();
  const fieldId = id ?? (typeof name === 'string' && name.length > 0 ? name : `pwd-${reactId}`);
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const [visible, setVisible] = useState(false);

  return (
    <div className={`ms-field ms-password-field${error ? ' ms-field--error' : ''}${className ? ` ${className}` : ''}`}>
      <label className="ms-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="ms-password-input-wrap">
        <input
          id={fieldId}
          name={name}
          className="ms-input"
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete={props.autoComplete ?? 'current-password'}
          {...props}
        />
        <button
          type="button"
          className="ms-password-toggle"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          <EyeIcon hidden={!visible} />
        </button>
      </div>
      {hint ? (
        <p id={hintId} className="ms-field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="ms-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}