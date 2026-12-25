import { MODEL_IDS, MODEL_NAMES, predictSeries, type Analysis, type MixtureFit, type SeriesResult } from '../engine/analyze';
import type { ModelFit, SeriesModelId } from '../engine/models';
import { fixed, latex, param, pValue, sig, stdErr } from './format';

/** One table, used for the page, the clipboard, CSV and LaTeX alike. */
export interface Table {
  id: string;
  title: string;
  head: string[];
  rows: string[][];
  /** Full-precision values for the CSV. */
  raw: (string | number)[][];
  notes: string[];
}

type Cell = [text: string, raw: string | number];
function table(id: string, title: string, head: string[], cells: Cell[][], notes: string[] = []): Table {
  return { id, title, head, notes, rows: cells.map((r) => r.map((c) => c[0])), raw: cells.map((r) => r.map((c) => c[1])) };
}
const num = (v: number, f: (v: number) => string): Cell => [f(v), Number.isFinite(v) ? v : ''];
const text = (s: string): Cell => [s, s];
const paramCells = (fit: ModelFit): Cell[] => fit.params.flatMap((p) => [num(p.value, (v) => param(p.name, v)), num(p.se, stdErr)]);
const statCells = (f: ModelFit): Cell[] => [num(f.stats.rad, (v) => fixed(v, 2)), num(f.stats.rmsd, (v) => sig(v, 3)), num(f.stats.r2, (v) => fixed(v, 4))];
const ok = (s: SeriesResult, id: SeriesModelId) => {
  const f = s.fits[id];
  return f.ok ? f.fit : null;
};

/** The first column already says w1, so mixtures show the number only. */
const label = (s: SeriesResult) => (Number.isNaN(s.w1) ? s.name : String(s.w1));

const PARAMS: Record<SeriesModelId, [string, string][]> = {
  vanthoff: [['A', ''], ['B', 'K']], apelblat: [['A', ''], ['B', 'K'], ['C', '']], lambdah: [['λ', ''], ['h', 'K']],
};
export const EQUATIONS: Record<SeriesModelId, string> = {
  vanthoff: 'ln x = A + B/T', apelblat: 'ln x = A + B/T + C ln T', lambdah: 'ln[1 + λ(1 − x)/x] = λh(1/T − 1/Tm)',
};

export function parameterTables(a: Analysis, first: string): Table[] {
  return MODEL_IDS.filter((id) => a.series.some((s) => s.fits[id].ok)).map((id) => {
    const head = [first, ...PARAMS[id].flatMap(([n, u]) => [u ? `${n} (${u})` : n, `SE(${n})`]), 'RAD (%)', 'RMSD', 'R²'];
    if (id === 'apelblat') head.push('p (C ≠ 0)');
    const skipped = a.series.filter((s) => !s.fits[id].ok);
    const cells = a.series.flatMap((s): Cell[][] => {
      const f = ok(s, id);
      if (!f) return [];
      const row = [text(label(s)), ...paramCells(f), ...statCells(f)];
      if (id === 'apelblat') row.push(num(s.pApelblat, pValue));
      return [row];
    });
    const notes = [EQUATIONS[id]];
    if (id === 'apelblat')
      notes.push('A, B and C are strongly correlated: quote them with all the digits shown, because rounding moves the curve. p tests whether the C ln T term improves on van’t Hoff.');
    for (const s of skipped) notes.push(`${s.name}: not fitted (${(s.fits[id] as { reason: string }).reason}).`);
    return table(`parameters-${id}`, `${MODEL_NAMES[id]} parameters`, head, cells, notes);
  });
}

export function comparisonTable(a: Analysis): Table {
  const r = a.ranking;
  const cells = r.models.map((m): Cell[] => [
    text(MODEL_NAMES[m.id]), num(m.k - 1, String), num(m.rad, (v) => fixed(v, 2)), num(m.looRad, (v) => fixed(v, 2)),
    num(m.rmsd, (v) => sig(v, 3)), num(m.aicc, (v) => fixed(v, 1)),
  ]);
  const notes = [`Over the ${r.seriesUsed} series (${r.points} points) that every listed model could fit.`];
  if (a.series.length > r.seriesUsed) notes.push(`${a.series.length - r.seriesUsed} series are left out of this comparison.`);
  return table('comparison', 'Model comparison', ['Model', 'Parameters', 'RAD (%)', 'Leave-one-out RAD (%)', 'RMSD', 'AICc'], cells, notes);
}

export function thermoTable(a: Analysis, first: string): Table | null {
  const rows = a.series.filter((s) => s.thermo);
  if (!rows.length) return null;
  const full = a.options.moleFraction;
  const f2 = (v: number) => fixed(v, 2);
  const f1 = (v: number) => fixed(v, 1);
  const head = [first, 'Thm (K)', 'ΔH (kJ mol⁻¹)', 'SE(ΔH)'];
  if (full) head.push('ΔG (kJ mol⁻¹)', 'SE(ΔG)', 'ΔS (J mol⁻¹ K⁻¹)', 'SE(ΔS)', 'ζH (%)', 'ζTS (%)');
  const cells = rows.map((s): Cell[] => {
    const t = s.thermo!;
    const c = [text(label(s)), num(t.Thm, f2), num(t.dH, f2), num(t.dHse, f2)];
    if (full) c.push(num(t.dG, f2), num(t.dGse, (v) => fixed(v, 3)), num(t.dS, f1), num(t.dSse, f1), num(t.zetaH, f1), num(t.zetaTS, f1));
    return c;
  });
  const notes = ['Apparent functions at the harmonic mean temperature Thm, from ln x against 1/T − 1/Thm. They describe the measured solubility, not an ideal solution.'];
  if (!full) notes.push('ΔG and ΔS depend on the concentration unit, so they are given for mole fractions only.');
  return table('thermodynamics', 'Apparent thermodynamic functions of dissolution', head, cells, notes);
}

export function mixtureTables(a: Analysis): Table[] {
  const m = a.mixture;
  if (!m || (!m.ja.length && !m.javh.length)) return [];
  const head = ['Model', 'J0 (K)', 'SE', 'J1 (K)', 'SE', 'J2 (K)', 'SE', 'RAD (%)', 'RAD with pure solvents (%)', 'Leave-one-out RAD (%)', 'RMSD', 'AICc'];
  const row = (label: string, f: MixtureFit): Cell[] => {
    if (!f.outcome.ok) return [text(`${label}, ${f.label}`), ...head.slice(1).map((): Cell => ['–', ''])];
    const fit = f.outcome.fit;
    const p = paramCells(fit);
    while (p.length < 6) p.push(['–', '']);
    return [text(`${label}, ${f.label}`), ...p, num(fit.stats.rad, (v) => fixed(v, 2)), num(f.radAll, (v) => fixed(v, 2)),
      num(fit.looRad, (v) => fixed(v, 2)), num(fit.stats.rmsd, (v) => sig(v, 3)), num(fit.aicc, (v) => fixed(v, 1))];
  };
  const cells = [...m.ja.map((f) => row('Jouyban-Acree', f)), ...m.javh.map((f) => row('Jouyban-Acree-van’t Hoff', f))];
  if (m.baseline) {
    const b: Cell[] = head.map((): Cell => ['–', '']);
    b[0] = text('Log-linear mixing (no fit)');
    b[7] = num(m.baseline.stats.rad, (v) => fixed(v, 2));
    b[10] = num(m.baseline.stats.rmsd, (v) => sig(v, 3));
    cells.unshift(b);
  }
  const notes = [
    'ln x = w1 ln x1 + w2 ln x2 + (w1 w2 / T) Σ Ji (w1 − w2)^i. w1 is the fraction of solvent 1.',
    'RAD counts the mixtures only. Some papers also average over the pure solvents, which gives the lower number in the next column.',
  ];
  if (m.pure) notes.push(`The van’t Hoff form uses A1 = ${param('A', m.pure.A1)}, B1 = ${param('B', m.pure.B1)} K, A2 = ${param('A', m.pure.A2)}, B2 = ${param('B', m.pure.B2)} K for the pure solvents.`);
  notes.push('The standard errors treat the pure-solvent values as exact. Compare AICc only within the same form.');
  if (m.skipped) notes.push(`${m.skipped} mixture points have no pure-solvent value at the same temperature and are left out of the Jouyban-Acree rows.`);
  return [table('mixture', 'Mixture models', head, cells, notes)];
}

export function dataTable(a: Analysis, first: string): Table {
  const ids = MODEL_IDS.filter((id) => a.series.some((s) => s.fits[id].ok));
  const best = a.mixture?.ja.find((f) => f.terms === a.mixture!.suggestedTerms);
  const ja = best?.outcome.ok ? best.outcome.fit : null;
  const head = [first, 'T (K)', 'Measured', ...ids.flatMap((id) => [MODEL_NAMES[id], '100 RD'])];
  if (ja) head.push('Jouyban-Acree', '100 RD');
  const pair = (x: number, c: number): Cell[] => [num(c, (v) => sig(v, 4)), num((100 * (x - c)) / x, (v) => fixed(v, 2))];
  const cells = a.series.flatMap((s) => s.T.map((T, i): Cell[] => {
    const row: Cell[] = [text(label(s)), num(T, (v) => fixed(v, 2)), num(s.x[i], (v) => sig(v, 4))];
    for (const id of ids) row.push(...pair(s.x[i], ok(s, id)?.calc[i] ?? NaN));
    if (ja) {
      const k = a.mixture!.points.findIndex((p) => p.w1 === s.w1 && p.T === T && p.x === s.x[i]);
      row.push(...pair(s.x[i], k < 0 ? NaN : ja.calc[k]));
    }
    return row;
  }));
  return table('data', 'Measured and calculated solubility', head, cells, ['100 RD = 100 (measured − calculated) / measured.']);
}

export { predictSeries };

const csvCell = (v: string | number) => {
  if (typeof v === 'number') return String(v);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const s = /^[=+\-@\t]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (t: Table) => [t.head, ...t.raw].map((r) => r.map(csvCell).join(',')).join('\r\n');
export const toTsv = (t: Table) => [t.head, ...t.rows].map((r) => r.join('\t')).join('\n');
export function toHtml(t: Table): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const tr = (r: string[], tag: string) => `<tr>${r.map((c) => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`;
  return `<table><thead>${tr(t.head, 'th')}</thead><tbody>${t.rows.map((r) => tr(r, 'td')).join('')}</tbody></table>`;
}
export function toLatex(t: Table): string {
  const line = (r: string[]) => `${r.map(latex).join(' & ')} \\\\`;
  return ['\\begin{table}', '\\centering', `\\caption{${latex(t.title)}}`, `\\begin{tabular}{l${'r'.repeat(t.head.length - 1)}}`, '\\hline',
    line(t.head), '\\hline', ...t.rows.map(line), '\\hline', '\\end{tabular}', '\\end{table}'].join('\n');
}
