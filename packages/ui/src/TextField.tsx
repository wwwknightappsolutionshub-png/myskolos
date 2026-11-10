import type { InputHTMLAttributes } from 'react';

export function TextField({
  label,
  id,
  hint,
  error,
  className,
  name,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  id?: string;
  /** Short explanation or sample of what the database expects. */
  hint?: string;
  /** Field-level validation message after sanitize/validate. */
  error?: string;
}) {
  const fieldId = id ?? (typeof name === 'string' && name.length > 0 ? name : 'field');
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`ms-field${error ? ' ms-field--error' : ''}${className ? ` ${className}` : ''}`}>
      <label className="ms-label" htmlFor={fieldId}>
        {label}
      </label>
      <input
        id={fieldId}
        name={name}
        className="ms-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...props}
      />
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
