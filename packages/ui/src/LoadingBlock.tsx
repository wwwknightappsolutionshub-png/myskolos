export function LoadingBlock({ label = 'Loading' }: { label?: string }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <p style={{ color: 'var(--ms-muted)' }}>{label}</p>
      <div className="ms-skeleton" style={{ width: '60%', marginBottom: 8 }} />
      <div className="ms-skeleton" style={{ width: '40%' }} />
    </div>
  );
}
