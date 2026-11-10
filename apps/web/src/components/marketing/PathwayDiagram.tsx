/** Decorative connected-pathways motif — illustrative, not a live product screenshot. */
export function PathwayDiagram() {
  return (
    <svg
      className="mkt-pathway"
      viewBox="0 0 640 420"
      role="img"
      aria-label="Illustrative diagram of connected school pathways: admissions, teaching, fees and portals"
    >
      <defs>
        <linearGradient id="mktPathFill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#004E89" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#007EA7" stopOpacity="0.85" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="640" height="420" rx="28" fill="#00203F" />
      <path
        d="M72 310 C160 250, 210 180, 290 160 S430 150, 520 110"
        fill="none"
        stroke="url(#mktPathFill)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M96 120 C180 140, 240 220, 320 250 S470 290, 560 300"
        fill="none"
        stroke="#007EA7"
        strokeWidth="3"
        strokeOpacity="0.55"
        strokeLinecap="round"
      />
      {[
        { cx: 96, cy: 120, label: 'Admit' },
        { cx: 290, cy: 160, label: 'Teach' },
        { cx: 320, cy: 250, label: 'Assess' },
        { cx: 520, cy: 110, label: 'Fees' },
        { cx: 560, cy: 300, label: 'Portal' },
      ].map((n) => (
        <g key={n.label}>
          <circle cx={n.cx} cy={n.cy} r="18" fill="#F4F8FB" />
          <circle cx={n.cx} cy={n.cy} r="8" fill="#007EA7" />
          <text
            x={n.cx}
            y={n.cy + 42}
            textAnchor="middle"
            fill="#D7E7F4"
            fontSize="16"
            fontFamily="Anek, Segoe UI, sans-serif"
          >
            {n.label}
          </text>
        </g>
      ))}
      <text x="40" y="56" fill="#F5F9FC" fontSize="22" fontFamily="Georgia, Times New Roman, serif">
        Connected pathways
      </text>
      <text x="40" y="84" fill="#9EB6C9" fontSize="14" fontFamily="Anek, Segoe UI, sans-serif">
        School-local boundaries stay intact
      </text>
    </svg>
  );
}
