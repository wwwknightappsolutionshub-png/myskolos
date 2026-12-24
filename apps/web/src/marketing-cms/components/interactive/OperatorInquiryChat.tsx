'use client';

import { useEffect, useId, useRef, useState } from 'react';

type ChatLine = {
  from: 'school' | 'platform';
  text: string;
};

type DraftLine = ChatLine & { visibleChars: number };

const SCRIPT: ChatLine[] = [
  {
    from: 'school',
    text: 'Good afternoon — we run a KG–SSS school and want one record for fees, results, and parent updates.',
  },
  {
    from: 'platform',
    text: 'Thanks for reaching out. Share your work email and school name in the form — our operator team picks up from there.',
  },
  {
    from: 'school',
    text: 'Understood. We will avoid pupil names or marks in this channel.',
  },
  {
    from: 'platform',
    text: 'Perfect. Inquiries are validated, rate-limited, and reviewed with tenant isolation in mind.',
  },
];

const TYPING_MS = 850;
const BETWEEN_MS = 700;
const CHAR_MS = 24;

function schedule(fn: () => void, ms: number, timers: number[]) {
  timers.push(window.setTimeout(fn, ms));
}

export function OperatorInquiryChat() {
  const regionId = useId();
  const windowRef = useRef<HTMLDivElement | null>(null);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [typingFrom, setTypingFrom] = useState<'school' | 'platform' | null>(null);
  const [draft, setDraft] = useState<DraftLine | null>(null);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers: number[] = [];
    let scriptIndex = 0;
    let charIndex = 0;

    function scrollToEnd() {
      const el = windowRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    }

    function startLine() {
      if (scriptIndex >= SCRIPT.length) return;
      const row = SCRIPT[scriptIndex]!;
      if (reduce) {
        setLines((prev) => [...prev, row]);
        scriptIndex += 1;
        schedule(() => startLine(), 120, timers);
        return;
      }
      setTypingFrom(row.from);
      schedule(() => {
        setTypingFrom(null);
        setDraft({ ...row, visibleChars: 0 });
        charIndex = 0;
        schedule(revealChars, CHAR_MS, timers);
      }, TYPING_MS, timers);
    }

    function revealChars() {
      const row = SCRIPT[scriptIndex];
      if (!row) return;
      charIndex += 1;
      if (charIndex <= row.text.length) {
        setDraft({ ...row, visibleChars: charIndex });
        scrollToEnd();
        schedule(revealChars, CHAR_MS, timers);
        return;
      }
      setDraft(null);
      setLines((prev) => [...prev, row]);
      scriptIndex += 1;
      scrollToEnd();
      schedule(startLine, BETWEEN_MS, timers);
    }

    schedule(startLine, 400, timers);

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    const el = windowRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, draft, typingFrom]);

  return (
    <div className="operator-chat" aria-labelledby={`${regionId}-label`}>
      <p id={`${regionId}-label`} className="operator-chat-kicker">
        Live operator thread (demo)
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
        {draft ? (
          <div
            className={`operator-chat-bubble operator-chat-bubble--${draft.from} operator-chat-bubble--composing`}
          >
            <span className="operator-chat-meta">
              {draft.from === 'school' ? 'School admin' : 'Platform provider'}
            </span>
            <p>
              {draft.text.slice(0, draft.visibleChars)}
              <span className="operator-chat-caret" aria-hidden="true" />
            </p>
          </div>
        ) : null}
        {typingFrom && !draft ? (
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