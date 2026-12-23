'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { browserApi } from '@/lib/browser-api';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;

type Props = {
  idleMinutes: number;
  logoutPath: string;
  signInPath: string;
};

/**
 * Signs out after idle time with no user input. Server sessions also expire on the API;
 * this keeps shared devices from showing a stale UI after the idle window.
 */
export function SessionIdleMonitor({ idleMinutes, logoutPath, signInPath }: Props) {
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signingOutRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(() => {
    clearTimer();
    const ms = Math.max(1, idleMinutes) * 60_000;
    timerRef.current = setTimeout(() => {
      void (async () => {
        if (signingOutRef.current) return;
        signingOutRef.current = true;
        try {
          await browserApi(logoutPath, { method: 'POST', csrf: true });
        } catch {
          /* Fail-closed toward sign-in even if logout fails. */
        } finally {
          router.replace(signInPath);
          router.refresh();
          signingOutRef.current = false;
        }
      })();
    }, ms);
  }, [clearTimer, idleMinutes, logoutPath, router, signInPath]);

  useEffect(() => {
    schedule();
    const onActivity = () => schedule();
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, onActivity, { passive: true });
    }
    return () => {
      clearTimer();
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, onActivity);
      }
    };
  }, [clearTimer, schedule]);

  return null;
}