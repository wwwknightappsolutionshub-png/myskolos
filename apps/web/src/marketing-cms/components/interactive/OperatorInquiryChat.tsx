'use client';

import { useEffect, useId, useRef, useState } from 'react';

type ChatLine = {
  from: 'school' | 'platform';
  text: string;
};

const SCRIPT: ChatLine[] = [
  {
    from: 'school',
    text: 'Good afternoon — we run a KG–SSS school and want one record for fees, results, and parent updates.',
  },
  {
    from: 'platform',
    text: 'Thanks for reaching out. Share your work email and school name in the form — our team picks up from there.',
  },
  {
    from: 'school',
    text: 'Sounds good. We will add our details in the form now.',
  },
  {
    from: 'platform',
    text: 'Perfect. We will follow up by email and help you plan the next steps for your school.',
  },
];

/** Pause after a bubble lands before the other side starts typing. */
const PAUSE_AFTER_MESSAGE_MS = 1_200;
const TYPING_BASE_MS = 1_600;
const TYPING_PER_CHAR_MS = 14;
const TYPING_CAP_MS = 3_400;
const INITIAL_DELAY_MS = 700;

function typingDelayMs(text: string): number {
  return Math.min(TYPING_CAP_MS, TYPING_BASE_MS + text.length * TYPING_PER_CHAR_MS);
}

function schedule(fn: () => void, ms: number, timers: number[]) {
  timers.push(window.setTimeout(fn, ms));
}

export function OperatorInquiryChat() {
  const regionId = useId();
  const windowRef = useRef<HTMLDivElement | null>(null);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [typingFrom, setTypingFrom] = useState<'school' | 'platform' | null>(null);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers: number[] = [];
    let scriptIndex = 0;

    function scrollToEnd() {
      const el = windowRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    }

    function playLine() {
      if (scriptIndex >= SCRIPT.length) {
        setTypingFrom(null);
        return;
      }
      const row = SCRIPT[scriptIndex]!;
      if (reduce) {
        setLines((prev) => [...prev, row]);
        scriptIndex += 1;
        schedule(playLine, 220, timers);
        return;
      }

      setTypingFrom(row.from);
      schedule(() => {
        setTypingFrom(null);
        setLines((prev) => [...prev, row]);
        scriptIndex += 1;
        scrollToEnd();
        schedule(playLine, PAUSE_AFTER_MESSAGE_MS, timers);
      }, typingDelayMs(row.text), timers);
    }

    schedule(playLine, INITIAL_DELAY_MS, timers);

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    const el = windowRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, typingFrom]);

  return (
    <div className="operator-chat" aria-labelledby={`${regionId}-label`}>
      <p id={`${regionId}-label`} className="operator-chat-kicker">
        Conversation preview
      </p>
      <div
        ref={windowRef}
        className="operator-chat-window"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {lines.map((line, index) => (
          <div
            key={`${line.from}-done-${index}`}
            className={`operator-chat-bubble operator-chat-bubble--${line.from}`}
          >
            <span className="operator-chat-meta">
              {line.from === 'school' ? 'School admin' : 'Platform provider'}
            </span>
            <p>{line.text}</p>
          </div>
        ))}
        {typingFrom ? (
          <div
            className={`operator-chat-bubble operator-chat-bubble--${typingFrom} operator-chat-bubble--typing`}
            aria-label={`${typingFrom === 'school' ? 'School' : 'Platform'} typing`}
          >
            <span className="operator-chat-meta">
              {typingFrom === 'school' ? 'School admin' : 'Platform provider'}
            </span>
            <span className="operator-chat-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}