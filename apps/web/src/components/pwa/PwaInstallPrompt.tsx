'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  PWA_INSTALL_DELAY_MS,
  PWA_INSTALL_DISMISS_KEY,
  pwaInstallDialogBody,
  pwaLooksLikeIos,
  pwaShouldAutoPrompt,
} from '@/lib/pwa-install-prompt';
import { pwaAudienceForHostname } from '@/lib/pwa-manifest';
import './pwa-install.css';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function isAutomatedBrowser(): boolean {
  return 'webdriver' in navigator && Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver);
}

function isStandalone(): boolean {
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  const ios = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standalone || ios;
}

export function PwaInstallPrompt() {
  const pathname = usePathname() ?? '/';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const deferred = useRef<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [ios, setIos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [audience, setAudience] = useState<'school' | 'marketing'>('marketing');

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferred.current = event as BeforeInstallPromptEvent;
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.isSecureContext) return;
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(PWA_INSTALL_DISMISS_KEY) === '1';
    } catch {
      return;
    }
    const should = pwaShouldAutoPrompt({
      pathname,
      dismissedThisSession: dismissed,
      standalone: isStandalone(),
      automatedBrowser: isAutomatedBrowser(),
      secureContext: window.isSecureContext,
    });
    if (!should) {
      setOpen(false);
      return;
    }
    setIos(pwaLooksLikeIos(navigator.userAgent, navigator.maxTouchPoints || 0));
    setAudience(pwaAudienceForHostname(window.location.hostname));
    const timer = window.setTimeout(() => setOpen(true), PWA_INSTALL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const node = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    node?.querySelector<HTMLElement>('.ms-pwa-install-primary')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const focusable = [...node.querySelectorAll<HTMLElement>('button')];
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open]);

  function dismiss() {
    try {
      if (window.isSecureContext) {
        sessionStorage.setItem(PWA_INSTALL_DISMISS_KEY, '1');
      }
    } catch {
      /* ignore */
    }
    setOpen(false);
  }

  async function install() {
    const event = deferred.current;
    if (event) {
      setBusy(true);
      setHint(null);
      try {
        await event.prompt();
        const choice = await event.userChoice;
        deferred.current = null;
        if (choice.outcome === 'accepted') dismiss();
      } catch {
        setHint(
          'The browser could not finish install just now. Try again, or use the browser menu → Install app.',
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    if (ios) {
      setHint('On iPhone or iPad, tap Share, then Add to Home Screen. Safari does not allow a one-tap install.');
      return;
    }
    setHint(
      'Open this school site in Chrome or Edge on your phone, then tap Install now. The phone’s browser shows the install sheet — we cannot add the icon without that step.',
    );
  }

  if (!open) return null;

  return (
    <div className="ms-pwa-install-backdrop" role="presentation" onClick={dismiss}>
      <div
        ref={dialogRef}
        className="ms-pwa-install-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <img
          className="ms-pwa-install-mark"
          src="/pwa/icon-192.png"
          width={56}
          height={56}
          alt=""
        />
        <h2 id={titleId}>Install MySkolOS</h2>
        <p>{pwaInstallDialogBody(audience)}</p>
        {ios ? (
          <p>
            On iPhone or iPad: tap Share, then <strong>Add to Home Screen</strong>.
          </p>
        ) : null}
        {hint ? <p className="ms-pwa-install-hint">{hint}</p> : null}
        <div className="ms-pwa-install-actions">
          <button type="button" className="ms-pwa-install-secondary" onClick={dismiss}>
            Not now
          </button>
          <button
            type="button"
            className="ms-pwa-install-primary"
            onClick={() => void install()}
            disabled={busy}
          >
            {busy ? 'Installing…' : 'Install now'}
          </button>
        </div>
      </div>
    </div>
  );
}
