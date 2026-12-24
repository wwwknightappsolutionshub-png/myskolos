'use client';

import { useEffect, useId, useState } from 'react';

type ChatLine = {
  from: 'school' | 'platform';
  text: string;
  atMs: number;
};

const SCRIPT: Omit<ChatLine, 'atMs'>[] = [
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

export function OperatorInquiryChat() {
  const regionId = useId();
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [typingFrom, setTypingFrom] = useState<'school' | 'platform' | null>('school');

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scripted = SCRIPT.map((row, index) => ({
      ...row,
      atMs: reduce ? index * 80 : 900 + index * 2800,
    }));

    const timers: number[] = [];
    scripted.forEach((row) => {
      timers.push(
        window.setTimeout(() => {
          setTypingFrom(row.from);
        }, Math.max(0, row.atMs - 700)),
      );
      timers.push(
        window.setTimeout(() => {
          setLines((prev) => [...prev, row]);
          setTypingFrom(null);
        }, row.atMs),
      );
    });

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  return (
    <div className="operator-chat" aria-labelledby={`${regionId}-label`}>
      <p id={`${regionId}-label`} className="operator-chat-kicker">
        Live operator thread (demo)
      </p>
      <div className="operator-chat-window" role="log" aria-live="polite" aria-relevant="additions">
        {lines.map((line, index) => (
          <div
            key={`${line.from}-${index}`}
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