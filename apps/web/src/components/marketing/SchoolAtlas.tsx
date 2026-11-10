/** Original full-bleed hero diagram — school pathways as layered geometry (not product UI). */
export function SchoolAtlas() {
  return (
    <svg
      className="atlas"
      viewBox="0 0 960 640"
      role="img"
      aria-label="Abstract diagram of connected school pathways: admissions, teaching, fees and family access"
    >
      <defs>
        <linearGradient id="atlasWash" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4A5D73" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#52697D" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#F4F8FB" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="atlasLine" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#4A5D73" stopOpacity="0.15" />
          <stop offset="50%" stopColor="#52697D" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#4A5D73" stopOpacity="0.15" />
        </linearGradient>
        <filter id="atlasSoft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
      </defs>

      <rect width="960" height="640" fill="url(#atlasWash)" />

      <ellipse
        className="atlas-glow"
        cx="620"
        cy="280"
        rx="260"
        ry="180"
        fill="#52697D"
        opacity="0.12"
        filter="url(#atlasSoft)"
      />

      {/* Horizon rails */}
      <g stroke="url(#atlasLine)" strokeWidth="1.5" fill="none">
        <path d="M40 120 H920" />
        <path d="M80 200 H880" opacity="0.7" />
        <path d="M120 280 H840" opacity="0.55" />
        <path d="M160 360 H800" opacity="0.4" />
        <path d="M200 440 H760" opacity="0.28" />
      </g>

      {/* Pathway arcs */}
      <g fill="none" stroke="#4A5D73" strokeWidth="2" opacity="0.55">
        <path className="atlas-arc atlas-arc-a" d="M120 480 C240 220, 420 180, 520 300" />
        <path className="atlas-arc atlas-arc-b" d="M520 300 C620 420, 760 360, 860 180" />
        <path className="atlas-arc atlas-arc-c" d="M200 160 C360 260, 480 480, 720 500" />
      </g>

      {/* Nodes */}
      <g className="atlas-nodes">
        <circle cx="120" cy="480" r="10" fill="#4A5D73" />
        <circle cx="520" cy="300" r="14" fill="#52697D" />
        <circle cx="860" cy="180" r="10" fill="#4A5D73" />
        <circle cx="200" cy="160" r="8" fill="#52697D" />
        <circle cx="720" cy="500" r="9" fill="#4A5D73" />
      </g>

      {/* Label plates — typographic markers, not UI chrome */}
      <g fontFamily="var(--font-ui), sans-serif" fontSize="13" fill="#4A5D73">
        <text x="136" y="476">Admit</text>
        <text x="538" y="296">Teach</text>
        <text x="760" y="168">Settle</text>
        <text x="214" y="156">Attend</text>
        <text x="736" y="496">Families</text>
      </g>
    </svg>
  );
}
