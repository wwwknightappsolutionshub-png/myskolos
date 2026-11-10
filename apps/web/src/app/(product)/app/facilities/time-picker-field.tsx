'use client';

import { useEffect, useRef, useState } from 'react';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export function TimePickerField({
  id,
  name,
  label,
  required,
  defaultValue,
}: {
  id: string;
  name: string;
  label: string;
  required?: boolean;
  defaultValue?: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultValue ?? '');
  const root = useRef<HTMLDivElement>(null);
  const hour = value.slice(0, 2);
  const minute = value.slice(3, 5);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function pickHour(nextHour: string) {
    setValue(`${nextHour}:${minute || '00'}`);
  }

  function pickMinute(nextMinute: string) {
    setValue(`${hour || '00'}:${nextMinute}`);
    setOpen(false);
  }

  return (
    <div className="ms-field">
      <label className="ms-label" htmlFor={id}>
        {label}
      </label>
      <div className="ms-time-picker" ref={root}>
        <div className="ms-time-picker-control">
        <input
          id={id}
          name={name}
          className="ms-input"
          value={value}
          placeholder="hh:mm"
          required={required}
          readOnly
          autoComplete="off"
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
        />
        <button
          type="button"
          className="ms-time-picker-clock"
          aria-label="Open time picker"
          onClick={() => setOpen((v) => !v)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <circle cx="12" cy="12" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 7.5v5l3.2 1.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        </div>
        {open ? (
          <div className="ms-time-picker-panel" role="dialog" aria-label="Choose time">
            <div className="ms-time-picker-col">
              <p>Hour</p>
              <ul>
                {HOURS.map((h) => (
                  <li key={h}>
                    <button
                      type="button"
                      className={hour === h ? 'is-on' : undefined}
                      onClick={() => pickHour(h)}
                    >
                      {h}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="ms-time-picker-col">
              <p>Minute</p>
              <ul>
                {MINUTES.map((m) => (
                  <li key={m}>
                    <button
                      type="button"
                      className={minute === m ? 'is-on' : undefined}
                      onClick={() => pickMinute(m)}
                    >
                      {m}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
