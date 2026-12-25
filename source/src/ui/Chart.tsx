import { useRef, useState } from 'preact/hooks';
import { sig } from './format';

export interface ChartSeries {
  name: string;
  color: string;
  marker: number;
  points: { x: number; y: number; note: string }[];
  line: [number, number][];
}
interface Props {
  id: string;
  title: string;
  xLabel: string;
  yLabel: string;
  series: ChartSeries[];
  yLog?: boolean;
  zeroLine?: boolean;
}

const W = 640;
const H = 420;
const M = { l: 78, r: 16, t: 14, b: 52 };
const FONT = 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif';

/** The eight marker shapes, so that series differ by more than colour. */
export function markerPath(kind: number, x: number, y: number, r = 4.6): string {
  const p = (pts: [number, number][]) => `M${pts.map(([a, b]) => `${(x + a * r).toFixed(2)},${(y + b * r).toFixed(2)}`).join('L')}Z`;
  switch (kind % 8) {
    case 0: return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
    case 1: return p([[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]);
    case 2: return p([[0, -1.2], [1.1, 0.8], [-1.1, 0.8]]);
    case 3: return p([[0, -1.3], [1.1, 0], [0, 1.3], [-1.1, 0]]);
    case 4: return p([[0, 1.2], [1.1, -0.8], [-1.1, -0.8]]);
    case 5: return p([[-0.4, -1.2], [0.4, -1.2], [0.4, -0.4], [1.2, -0.4], [1.2, 0.4], [0.4, 0.4], [0.4, 1.2], [-0.4, 1.2], [-0.4, 0.4], [-1.2, 0.4], [-1.2, -0.4], [-0.4, -0.4]]);
    case 6: return p([[0, -1.2], [1.14, -0.37], [0.7, 0.97], [-0.7, 0.97], [-1.14, -0.37]]);
    default: return p([[-1.2, 0], [0.8, -1.1], [0.8, 1.1]]);
  }
}

export function linearTicks(lo: number, hi: number, n = 6): number[] {
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999)!;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}
export function logTicks(lo: number, hi: number): number[] {
  const all = (m: number[]) => {
    const out: number[] = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++)
      for (const k of m) {
        const v = Number(`${k}e${e}`);
        if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v);
      }
    return out;
  };
  const decades = all([1]);
  return decades.length >= 4 ? decades : all([1, 2, 5]).length >= 3 ? all([1, 2, 5]) : linearTicks(lo, hi, 4);
}
const tickText = (v: number) => (v === 0 ? '0' : Math.abs(v) < 1e-3 ? sig(v, 2).replace('.0 ×', ' ×') : String(Number(v.toPrecision(6))).replace('-', '−'));

export function Chart({ id, title, xLabel, yLabel, series, yLog, zeroLine }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ px: number; py: number; name: string; note: string; color: string } | null>(null);
  const pts = series.flatMap((s) => [...s.points.map((p) => [p.x, p.y]), ...s.line]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (!pts.length) return null;
  const range = (v: number[]) => v.reduce(([a, b], q) => [Math.min(a, q), Math.max(b, q)], [Infinity, -Infinity]);
  let [x0, x1] = range(pts.map((p) => p[0]));
  let [y0, y1] = range(pts.map((p) => p[1]));
  if (zeroLine) [y0, y1] = [Math.min(y0, 0), Math.max(y1, 0)];
  const padX = (x1 - x0 || 1) * 0.04;
  [x0, x1] = [x0 - padX, x1 + padX];
  if (yLog) [y0, y1] = [y0 / 1.15, y1 * 1.15];
  else {
    const pad = (y1 - y0 || Math.abs(y1) || 1) * 0.06;
    [y0, y1] = [y0 >= 0 && y0 - pad < 0 ? 0 : y0 - pad, y1 + pad];
  }
  const sx = (v: number) => M.l + ((v - x0) / (x1 - x0)) * (W - M.l - M.r);
  const f = yLog ? Math.log10 : (v: number) => v;
  const sy = (v: number) => H - M.b - ((f(v) - f(y0)) / (f(y1) - f(y0))) * (H - M.t - M.b);
  const xt = linearTicks(x0, x1);
  const yt = yLog ? logTicks(y0, y1) : linearTicks(y0, y1);

  const cols = Math.min(4, Math.max(1, Math.floor((W - 20) / (34 + 7.2 * Math.max(...series.map((s) => s.name.length))))));
  const legendRows = series.length > 1 ? Math.ceil(series.length / cols) : 0;
  const height = H + legendRows * 19 + (legendRows ? 6 : 0);

  const move = (e: PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const mx = ((e.clientX - box.left) / box.width) * W;
    const my = ((e.clientY - box.top) / box.height) * height;
    let best: typeof hover = null;
    let d = 24;
    for (const s of series)
      for (const p of s.points) {
        const dist = Math.hypot(sx(p.x) - mx, sy(p.y) - my);
        if (dist < d) [d, best] = [dist, { px: sx(p.x), py: sy(p.y), name: s.name, note: p.note, color: s.color }];
      }
    setHover(best);
  };

  return (
    <figure class="chart">
      <figcaption>{title}</figcaption>
      <div class="chart-box">
        <svg ref={svg} id={id} viewBox={`0 0 ${W} ${height}`} xmlns="http://www.w3.org/2000/svg" role="img"
          aria-label={`${title}. The values are in the tables on this page.`} font-family={FONT} font-size="13" onPointerMove={move} onPointerLeave={() => setHover(null)}>
          <rect width={W} height={height} fill="#ffffff" />
          {yt.map((v) => (
            <g key={`y${v}`}>
              <line x1={M.l} x2={W - M.r} y1={sy(v)} y2={sy(v)} stroke="#e8e8e8" />
              <text x={M.l - 7} y={sy(v) + 4} text-anchor="end" fill="#555555">{tickText(v)}</text>
            </g>
          ))}
          {xt.map((v) => (
            <g key={`x${v}`}>
              <line x1={sx(v)} x2={sx(v)} y1={H - M.b} y2={H - M.b + 5} stroke="#777777" />
              <text x={sx(v)} y={H - M.b + 19} text-anchor="middle" fill="#555555">{tickText(v)}</text>
            </g>
          ))}
          {zeroLine && <line x1={M.l} x2={W - M.r} y1={sy(0)} y2={sy(0)} stroke="#777777" />}
          <path d={`M${M.l},${M.t}V${H - M.b}H${W - M.r}`} fill="none" stroke="#777777" />
          <text x={(M.l + W - M.r) / 2} y={H - 10} text-anchor="middle" fill="#222222">{xLabel}</text>
          <text transform={`translate(15 ${(M.t + H - M.b) / 2}) rotate(-90)`} text-anchor="middle" fill="#222222">{yLabel}</text>
          {series.map((s, i) => {
            const good = s.line.filter(([, y]) => Number.isFinite(y));
            return good.length > 1 && <path key={`l${i}`} fill="none" stroke={s.color} stroke-width="2" stroke-linejoin="round"
              d={`M${good.map(([x, y]) => `${sx(x).toFixed(2)},${sy(y).toFixed(2)}`).join('L')}`} />;
          })}
          {series.map((s, i) => s.points.map((p, k) => (
            <path key={`p${i}-${k}`} class="mark" d={markerPath(s.marker, sx(p.x), sy(p.y))} fill={s.color} stroke="#ffffff" stroke-width="1" />
          )))}
          {legendRows > 0 && series.map((s, i) => {
            const x = 20 + (i % cols) * ((W - 20) / cols);
            const y = H + 12 + Math.floor(i / cols) * 19;
            return (
              <g key={`g${i}`}>
                <line x1={x - 9} x2={x + 9} y1={y} y2={y} stroke={s.color} stroke-width="2" />
                <path d={markerPath(s.marker, x, y)} fill={s.color} stroke="#ffffff" stroke-width="1" />
                <text x={x + 15} y={y + 4.5} fill="#333333">{s.name}</text>
              </g>
            );
          })}
        </svg>
        {hover && (
          <div class="tip" style={{ left: `${(100 * hover.px) / W}%`, top: `${(100 * hover.py) / height}%` }}>
            <strong>{hover.note}</strong>
            <span><i style={{ background: hover.color }} />{hover.name}</span>
          </div>
        )}
      </div>
      <div class="row no-print">
        <button type="button" class="small" onClick={() => savePng(svg.current!, `${id}.png`)}>PNG</button>
        <button type="button" class="small" onClick={() => download(`${id}.svg`, svgText(svg.current!), 'image/svg+xml')}>SVG</button>
      </div>
    </figure>
  );
}

export function download(name: string, data: string | Blob, type = 'text/plain') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type: `${type};charset=utf-8` }) : data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function svgText(el: SVGSVGElement): string {
  const copy = el.cloneNode(true) as SVGSVGElement;
  const [, , w, h] = el.getAttribute('viewBox')!.split(' ');
  copy.setAttribute('width', w);
  copy.setAttribute('height', h);
  return new XMLSerializer().serializeToString(copy);
}

/** Renders at three times the size, about 300 dpi in a 6.5-inch figure. */
function savePng(el: SVGSVGElement, name: string) {
  const [, , w, h] = el.getAttribute('viewBox')!.split(' ').map(Number);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = w * 3;
    c.height = h * 3;
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => b && download(name, b), 'image/png');
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText(el))}`;
}
