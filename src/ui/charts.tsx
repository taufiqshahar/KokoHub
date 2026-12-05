// Dependency-free SVG charts. Responsive via viewBox; values labelled directly
// so the charts stay readable when printed in black & white.

export interface ComboPoint {
  label: string;
  bar: number;
  line: number | null; // percent
}

export function ComboChart({ points, barLabel, lineLabel }: { points: ComboPoint[]; barLabel: string; lineLabel: string }) {
  const W = 640;
  const H = 240;
  const pad = { l: 34, r: 40, t: 16, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const maxBar = Math.max(1, ...points.map((p) => p.bar));
  const step = iw / Math.max(1, points.length);
  const bw = Math.min(64, step * 0.55);
  const x = (i: number) => pad.l + step * i + step / 2;
  const yBar = (v: number) => pad.t + ih - (v / maxBar) * ih;
  const yPct = (v: number) => pad.t + ih - (v / 100) * ih;
  const line = points
    .map((p, i) => (p.line === null ? null : `${x(i)},${yPct(p.line)}`))
    .filter(Boolean)
    .join(' ');

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${barLabel} dan ${lineLabel} mengikut bulan`}>
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={yPct(t)} y2={yPct(t)} className="grid" />
            <text x={W - pad.r + 6} y={yPct(t) + 4} className="axis">{t}%</text>
          </g>
        ))}
        {points.map((p, i) => (
          <g key={p.label}>
            <rect x={x(i) - bw / 2} y={yBar(p.bar)} width={bw} height={pad.t + ih - yBar(p.bar)} rx={6} className="bar" />
            <text x={x(i)} y={yBar(p.bar) - 5} textAnchor="middle" className="val">{p.bar}</text>
            <text x={x(i)} y={H - 8} textAnchor="middle" className="axis">{p.label}</text>
          </g>
        ))}
        {line && <polyline points={line} className="line" />}
        {points.map((p, i) => p.line !== null && (
          <g key={`d${p.label}`}>
            <circle cx={x(i)} cy={yPct(p.line)} r={4.5} className="dot" />
            <text x={x(i)} y={yPct(p.line) - 9} textAnchor="middle" className="val line-val">{Math.round(p.line)}%</text>
          </g>
        ))}
      </svg>
      <figcaption className="legend">
        <span><i className="lg-bar" />{barLabel}</span>
        <span><i className="lg-line" />{lineLabel}</span>
      </figcaption>
    </figure>
  );
}

export interface HBarItem {
  label: string;
  value: number | null;
  color?: string;
  sub?: string;
}

export function HBarList({ items, empty = 'Tiada data' }: { items: HBarItem[]; empty?: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="hbars">
      {items.map((it) => (
        <li key={it.label}>
          <span className="hb-label" title={it.label}>{it.label}{it.sub && <small>{it.sub}</small>}</span>
          <span className="hb-track"><span style={{ width: `${it.value ?? 0}%`, background: it.color }} /></span>
          <span className="hb-val">{it.value === null ? '–' : `${Math.round(it.value * 10) / 10}%`}</span>
        </li>
      ))}
    </ul>
  );
}

export function ColumnChart({ items, threshold }: { items: HBarItem[]; threshold: number }) {
  const W = Math.max(320, items.length * 48 + 58);
  const H = 230;
  const pad = { t: 18, b: 70, l: 58 };
  const ih = H - pad.t - pad.b;
  const step = (W - pad.l) / Math.max(1, items.length);
  const bw = Math.min(30, step * 0.6);
  const y = (v: number) => pad.t + ih - (v / 100) * ih;
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ minWidth: W }} role="img" aria-label="Kehadiran mengikut kelas">
        <line x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} className="threshold" />
        {items.map((it, i) => {
          const v = it.value ?? 0;
          const cx = pad.l + step * i + step / 2;
          return (
            <g key={it.label}>
              <rect x={cx - bw / 2} y={y(v)} width={bw} height={pad.t + ih - y(v)} rx={4}
                fill={it.value === null ? '#e2e8f0' : v < threshold ? '#f59e0b' : '#10b981'} />
              <text x={cx} y={y(v) - 4} textAnchor="middle" className="val">{it.value === null ? '–' : `${Math.round(v)}%`}</text>
              <text x={cx + 4} y={H - pad.b + 14} textAnchor="end" transform={`rotate(-40 ${cx + 4} ${H - pad.b + 14})`} className="axis">{it.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
