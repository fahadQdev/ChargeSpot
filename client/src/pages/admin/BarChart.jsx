import { useState } from 'react';

/** Single-series bar chart with a hover tooltip. One hue, recessive grid, no dual axis. */
export default function BarChart({ data, valueKey, labelKey = 'day', format = (v) => v, title }) {
  const [hover, setHover] = useState(null);
  const W = 640; const H = 200; const PAD = { l: 44, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey])));
  const nice = Math.ceil(max / Math.pow(10, Math.floor(Math.log10(max)))) * Math.pow(10, Math.floor(Math.log10(max)));
  const iw = W - PAD.l - PAD.r; const ih = H - PAD.t - PAD.b;
  const bw = iw / data.length;
  const ticks = [0, nice / 2, nice];
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {ticks.map((t) => {
            const y = PAD.t + ih - (t / nice) * ih;
            return <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} className="grid" /><text x={PAD.l - 6} y={y + 4} className="axis" textAnchor="end">{format(t)}</text></g>;
          })}
          {data.map((d, i) => {
            const v = Number(d[valueKey]);
            const h = (v / nice) * ih;
            const x = PAD.l + i * bw + 1;
            const w = Math.max(2, bw - 2);
            const y = PAD.t + ih - h;
            const r = Math.min(4, w / 2, h);
            return (
              <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={PAD.l + i * bw} y={PAD.t} width={bw} height={ih} fill="transparent" />
                {h > 0 && <path className={hover === i ? 'bar on' : 'bar'}
                  d={`M${x},${PAD.t + ih} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${PAD.t + ih} Z`} />}
                {(i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) &&
                  <text x={x + w / 2} y={H - 8} className="axis" textAnchor="middle">{String(d[labelKey]).slice(5)}</text>}
              </g>
            );
          })}
          <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih} y2={PAD.t + ih} className="baseline" />
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${((PAD.l + (hover + 0.5) * bw) / W) * 100}%` }}>
            <strong>{format(data[hover][valueKey])}</strong><br />{data[hover][labelKey]}
          </div>
        )}
      </div>
    </figure>
  );
}
