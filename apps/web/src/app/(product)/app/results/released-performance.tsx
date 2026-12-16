export type ReleasedClass = {
  className: string;
  issued: number;
  averagePercent: number | null;
};

export type ReleasedSubject = {
  subjectName: string;
  averagePercent: number;
  cards: number;
};

function BarList({
  rows,
}: {
  rows: Array<{ label: string; value: number | null; detail: string }>;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value ?? 0));
  if (rows.length === 0) return <p className="ms-rel-empty">Nothing issued for this term yet.</p>;
  return (
    <ul className="ms-rel-bars">
      {rows.map((row) => (
        <li key={row.label}>
          <span>{row.label}</span>
          <span className="ms-rel-track" aria-hidden="true">
            <span style={{ width: `${((row.value ?? 0) / max) * 100}%` }} />
          </span>
          <strong>{row.value == null ? '—' : row.value}</strong>
          <em>{row.detail}</em>
        </li>
      ))}
    </ul>
  );
}

export function ReleasedPerformance({
  classes,
  subjects,
}: {
  classes: ReleasedClass[];
  subjects: ReleasedSubject[];
}) {
  return (
    <section className="ms-rel" aria-label="Released academic performance">
      <p>
        Issued report cards only. Draft marks, draft report cards, and unpublished result snapshots
        are not included. Pass rate, rank, and highest or lowest are not shown: those rules are not
        defined.
      </p>
      <div className="ms-rel-grid">
        <article>
          <h2>By class</h2>
          <BarList
            rows={classes.map((row) => ({
              label: row.className,
              value: row.averagePercent,
              detail: `${row.issued} issued`,
            }))}
          />
        </article>
        <article>
          <h2>By subject</h2>
          <BarList
            rows={subjects.map((row) => ({
              label: row.subjectName,
              value: row.averagePercent,
              detail: `${row.cards} cards`,
            }))}
          />
        </article>
      </div>
    </section>
  );
}
