"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Table2, LineChart as LineIcon } from "lucide-react";

/**
 * Small, dependency-free SVG charts. Rules (from the dataviz method): one y axis,
 * 2px lines, series colours in fixed order, a legend for two or more series,
 * hover tooltips, text in text colours and a table view for every chart.
 */
export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"] as const;

export type Series = { name: string; values: number[]; color?: string };
type Fmt = (n: number) => string;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * p;
}

function ticks(max: number, count = 4) {
  const top = niceMax(max);
  return Array.from({ length: count + 1 }, (_, i) => (top / count) * i);
}

function xTickIdx(n: number, width: number) {
  const want = Math.max(2, Math.min(n, Math.floor(width / 90)));
  if (n <= want) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / (want - 1);
  return Array.from({ length: want }, (_, i) => Math.round(i * step));
}

function Legend({ series, bar, right }: { series: Series[]; bar?: boolean; right?: ReactNode }) {
  return (
    <div className="row between" style={{ marginBottom: 10, minHeight: 24 }}>
      <div className="legend" aria-hidden={series.length < 2}>
        {series.length >= 2 &&
          series.map((s, i) => (
            <span key={s.name}>
              <i className={bar ? "bar" : ""} style={{ background: s.color ?? SERIES[i] }} />
              {s.name}
            </span>
          ))}
      </div>
      {right}
    </div>
  );
}

function DataTable({ labels, series, format, caption }: { labels: string[]; series: Series[]; format: Fmt; caption: string }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 280, overflow: "auto" }}>
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {series.map((s) => (
              <th scope="col" key={s.name} className="num">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={l + i}>
              <td>{l}</td>
              {series.map((s) => (
                <td key={s.name} className="num">
                  {format(s.values[i] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ViewToggle({ table, setTable }: { table: boolean; setTable: (v: boolean) => void }) {
  return (
    <button type="button" className="btn ghost sm" onClick={() => setTable(!table)} aria-pressed={table} title={table ? "Show chart" : "Show as table"}>
      {table ? <LineIcon size={14} /> : <Table2 size={14} />}
      {table ? "Chart" : "Table"}
    </button>
  );
}

type ChartProps = { labels: string[]; series: Series[]; format?: Fmt; axisFormat?: Fmt; height?: number; title: string; empty?: ReactNode };

const PAD = { l: 44, r: 12, t: 10, b: 26 };

export function LineChart({ labels, series, format = (n) => String(n), axisFormat, height = 240, title, empty }: ChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const gid = useId().replace(/:/g, "");
  const n = labels.length;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ys = ticks(max);
  const top = ys[ys.length - 1];
  const iw = Math.max(0, width - PAD.l - PAD.r);
  const ih = height - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / top) * ih;
  const allZero = max === 0;
  const af = axisFormat ?? format;

  const paths = useMemo(
    () => series.map((s) => s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, width, height, top],
  );

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n <= 1 ? 0 : Math.round((px / r.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div>
      <Legend series={series} right={<ViewToggle table={table} setTable={setTable} />} />
      {table ? (
        <DataTable labels={labels} series={series} format={format} caption={title} />
      ) : (
        <div className="chart" ref={ref} style={{ height }}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={`${title}. ${allZero ? "No activity in this period." : `Peak ${format(max)}.`} Use the table view for exact values.`}>
              <defs>
                {series.map((s, si) => (
                  <linearGradient key={si} id={`${gid}-g${si}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={s.color ?? SERIES[si]} stopOpacity={series.length === 1 ? 0.22 : 0} />
                    <stop offset="100%" stopColor={s.color ?? SERIES[si]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <g className="grid">
                {ys.map((t) => (
                  <line key={t} x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} />
                ))}
              </g>
              <g className="axis">
                {ys.map((t) => (
                  <text key={t} x={PAD.l - 8} y={y(t) + 4} textAnchor="end">
                    {af(t)}
                  </text>
                ))}
                {xTickIdx(n, iw).map((i) => (
                  <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
                    {labels[i]}
                  </text>
                ))}
              </g>
              {series.length === 1 && n > 1 && <path className="chart-area" d={`${paths[0]}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#${gid}-g0)`} />}
              {series.map((s, si) => (
                <path key={s.name} className="chart-line" pathLength={1} d={paths[si]} fill="none" stroke={s.color ?? SERIES[si]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {hover !== null && (
                <g>
                  <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} />
                  {series.map((s, si) => (
                    <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4.5} fill={s.color ?? SERIES[si]} stroke="var(--surface)" strokeWidth={2} />
                  ))}
                </g>
              )}
              <rect x={PAD.l} y={0} width={iw} height={height} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
            </svg>
          )}
          {hover !== null && width > 0 && (
            <div className="chart-tip" style={{ left: Math.min(Math.max(x(hover), 90), width - 90), top: Math.min(...series.map((s) => y(s.values[hover] ?? 0))) }}>
              <div className="t">{labels[hover]}</div>
              {series.map((s, si) => (
                <div className="r" key={s.name}>
                  <span>
                    <i className="dot" style={{ background: s.color ?? SERIES[si] }} />
                    {s.name}
                  </span>
                  <b>{format(s.values[hover] ?? 0)}</b>
                </div>
              ))}
            </div>
          )}
          {allZero && empty && <div className="chart-empty">{empty}</div>}
        </div>
      )}
    </div>
  );
}

export function BarChart({ labels, series, format = (n) => String(n), axisFormat, height = 240, title, empty }: ChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const n = labels.length;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ys = ticks(max);
  const top = ys[ys.length - 1];
  const iw = Math.max(0, width - PAD.l - PAD.r);
  const ih = height - PAD.t - PAD.b;
  const slot = n ? iw / n : 0;
  const groupW = Math.min(slot * 0.72, 44);
  const k = series.length;
  const barW = Math.max(1, (groupW - (k - 1) * 2) / k);
  const y = (v: number) => PAD.t + ih - (v / top) * ih;
  const allZero = max === 0;
  const af = axisFormat ?? format;

  const bar = (x0: number, v: number) => {
    const h = Math.max(0, PAD.t + ih - y(v));
    if (h <= 0) return "";
    const r = Math.min(4, barW / 2, h);
    const yb = PAD.t + ih;
    const yt = yb - h;
    return `M${x0},${yb}V${yt + r}Q${x0},${yt} ${x0 + r},${yt}H${x0 + barW - r}Q${x0 + barW},${yt} ${x0 + barW},${yt + r}V${yb}Z`;
  };

  return (
    <div>
      <Legend series={series} bar right={<ViewToggle table={table} setTable={setTable} />} />
      {table ? (
        <DataTable labels={labels} series={series} format={format} caption={title} />
      ) : (
        <div className="chart" ref={ref} style={{ height }}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={`${title}. ${allZero ? "No activity in this period." : `Peak ${format(max)}.`} Use the table view for exact values.`}>
              <g className="grid">
                {ys.map((t) => (
                  <line key={t} x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} />
                ))}
              </g>
              <g className="axis">
                {ys.map((t) => (
                  <text key={t} x={PAD.l - 8} y={y(t) + 4} textAnchor="end">
                    {af(t)}
                  </text>
                ))}
                {xTickIdx(n, iw).map((i) => (
                  <text key={i} x={PAD.l + slot * i + slot / 2} y={height - 6} textAnchor="middle">
                    {labels[i]}
                  </text>
                ))}
              </g>
              {hover !== null && <rect x={PAD.l + slot * hover} y={PAD.t} width={slot} height={ih} fill="var(--surface-2)" opacity={0.6} />}
              {labels.map((_, i) => {
                const gx = PAD.l + slot * i + (slot - groupW) / 2;
                return series.map((s, si) => <path key={`${i}-${si}`} className="chart-bar" style={{ animationDelay: `${Math.min(i * 24, 420)}ms` }} d={bar(gx + si * (barW + 2), s.values[i] ?? 0)} fill={s.color ?? SERIES[si]} />);
              })}
              <line className="baseline" x1={PAD.l} x2={width - PAD.r} y1={PAD.t + ih} y2={PAD.t + ih} />
              {labels.map((l, i) => (
                <rect key={l + i} x={PAD.l + slot * i} y={0} width={slot} height={height} fill="transparent" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
              ))}
            </svg>
          )}
          {hover !== null && width > 0 && (
            <div className="chart-tip" style={{ left: Math.min(Math.max(PAD.l + slot * hover + slot / 2, 90), width - 90), top: Math.min(...series.map((s) => y(s.values[hover] ?? 0))) }}>
              <div className="t">{labels[hover]}</div>
              {series.map((s, si) => (
                <div className="r" key={s.name}>
                  <span>
                    <i className="dot" style={{ background: s.color ?? SERIES[si] }} />
                    {s.name}
                  </span>
                  <b>{format(s.values[hover] ?? 0)}</b>
                </div>
              ))}
            </div>
          )}
          {allZero && empty && <div className="chart-empty">{empty}</div>}
        </div>
      )}
    </div>
  );
}

/** Decorative trend line for stat cards; the number on the card is the data. */
export function Sparkline({ values, color = SERIES[0], height = 34 }: { values: number[]; color?: string; height?: number }) {
  const w = 120;
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`);
  return (
    <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden focusable="false">
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Ranked horizontal bars (countries, plans, reasons). Values are labelled, so colour is not needed to read them. */
export function HBars({ rows, format = (n) => String(n), empty = "No data in this period." }: { rows: { label: string; value: number; hint?: string }[]; format?: Fmt; empty?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length || max === 0) return <p className="muted" style={{ margin: 0, fontSize: 13 }}>{empty}</p>;
  return (
    <div role="list">
      {rows.map((r) => (
        <div className="hbar" role="listitem" key={r.label} title={r.hint}>
          <span className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {r.label}
          </span>
          <div className="track" aria-hidden>
            <div className="fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <b className="tabular">{format(r.value)}</b>
        </div>
      ))}
    </div>
  );
}
