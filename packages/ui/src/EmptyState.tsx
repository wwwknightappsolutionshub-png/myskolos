export function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="ms-empty">
      <h2 className="ms-display" style={{ color: 'var(--ms-navy)', marginBottom: '0.5rem' }}>
        {title}
      </h2>
      {detail ? <p>{detail}</p> : null}
    </div>
  );
}
