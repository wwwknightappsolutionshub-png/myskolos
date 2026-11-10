'use client';

import { useEffect, useState } from 'react';

type DocumentRow = {
  kind: string;
  title: string;
  body: string;
  effectiveOn: string | null;
  revision: number;
};

export function PublishedNotice({ kind }: { kind: 'privacy' | 'data_processing' }) {
  const [doc, setDoc] = useState<DocumentRow | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/public/marketing', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('unavailable'))))
      .then((body: { documents?: DocumentRow[] }) => {
        if (cancelled) return;
        setDoc(body.documents?.find((row) => row.kind === kind) ?? null);
      })
      .catch(() => {
        if (!cancelled) setDoc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  if (doc === undefined) return <p>Loading the published notice.</p>;
  if (!doc) {
    return (
      <p>
        This notice is not published yet. Draft text stays in the platform owner’s content records and
        is not shown here.
      </p>
    );
  }
  return (
    <article>
      <h1 className="mkt-display">{doc.title}</h1>
      {doc.effectiveOn ? <p>Effective {doc.effectiveOn}. Revision {doc.revision}.</p> : null}
      {doc.body.split(/\n\n+/).map((paragraph) => (
        <p key={paragraph.slice(0, 40)}>{paragraph}</p>
      ))}
    </article>
  );
}
