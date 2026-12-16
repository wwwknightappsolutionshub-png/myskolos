'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export function SelectMenu({
  id: idProp,
  name,
  className,
  value: valueProp,
  defaultValue = '',
  onChange,
  options,
  placeholder = 'Select one',
  disabled,
  required,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  className?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}) {
  const autoId = useId();
  const controlId = idProp ?? autoId;
  const listId = `${controlId}-list`;
  const isControlled = valueProp !== undefined;
  const [internal, setInternal] = useState(defaultValue);
  const value = isControlled ? valueProp : internal;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const enabledOptions = options.filter((o) => !o.disabled);
  const selected = options.find((o) => o.value === value);
  const showPlaceholder = !selected && value === '';
  const display = selected?.label ?? (value && !selected ? value : placeholder);

  const commit = useCallback(
    (next: string) => {
      if (!isControlled) setInternal(next);
      onChange?.(next);
      setOpen(false);
      setActiveIndex(-1);
    },
    [isControlled, onChange],
  );

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const idx = enabledOptions.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
  }, [open, enabledOptions, value]);

  function onTriggerKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
    }
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % enabledOptions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? enabledOptions.length - 1 : i - 1));
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const pick = enabledOptions[activeIndex];
      if (pick) commit(pick.value);
    }
  }

  return (
    <div ref={rootRef} className={`ms-select${className ? ` ${className}` : ''}`}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        type="button"
        id={controlId}
        className="ms-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-required={required || undefined}
        onClick={() => {
          if (disabled) return;
          setOpen((o) => !o);
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span className={`ms-select-value${showPlaceholder ? ' ms-select-placeholder' : ''}`}>{display}</span>
        <svg className="ms-select-chevron" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <ul id={listId} className="ms-select-list" role="listbox" aria-labelledby={ariaLabelledBy ?? controlId}>
          {options.map((opt) => (
            <li key={opt.value || '__empty'} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={opt.value === value}
                disabled={opt.disabled}
                className={
                  opt.value === value
                    ? 'is-selected'
                    : enabledOptions[activeIndex]?.value === opt.value
                      ? 'is-active'
                      : ''
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!opt.disabled) commit(opt.value);
                }}
              >
                {opt.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  id,
  hint,
  error,
  className,
  ...menuProps
}: {
  label: string;
  id?: string;
  hint?: string;
  error?: string;
  className?: string;
} & Omit<Parameters<typeof SelectMenu>[0], 'id' | 'aria-labelledby'>) {
  const fieldId = id ?? (typeof menuProps.name === 'string' && menuProps.name.length > 0 ? menuProps.name : undefined);
  const autoId = useId();
  const controlId = fieldId ?? autoId;
  const labelId = `${controlId}-label`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`ms-field${error ? ' ms-field--error' : ''}${className ? ` ${className}` : ''}`}>
      <label className="ms-label" id={labelId} htmlFor={controlId}>
        {label}
      </label>
      <SelectMenu
        id={controlId}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        {...menuProps}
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