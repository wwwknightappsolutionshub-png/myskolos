'use client';

import React, { useEffect, useState } from 'react';

type Link = { href?: string | null; label?: string | null };

export function NavToggleClient({ links }: { links: Link[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle('nav-open', open);
    return () => document.body.classList.remove('nav-open');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 901px)');
    const onChange = () => {
      if (mq.matches) setOpen(false);
    };
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <>
      <button
        className="nav-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="site-nav"
        aria-label={open ? 'Close menu' : 'Menu'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="nav-toggle-icon" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      <nav id="site-nav" className={`site-nav${open ? ' is-open' : ''}`} aria-label="Primary">
        {links.map((item, index) =>
          item?.href && item?.label ? (
            <a
              key={`${item.href}-${index}`}
              href={item.href}
              className={item.label.toLowerCase().includes('get started') ? 'btn btn-action' : undefined}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </a>
          ) : null,
        )}
      </nav>
    </>
  );
}
