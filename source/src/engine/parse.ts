import type { Point } from './analyze';

export type Unit = 'x' | 'g100g' | 'other';
export interface ParseOptions {
  mode: 'pure' | 'mixture';
  layout: 'auto' | 'wide' | 'transposed' | 'long';
  temperature: 'auto' | 'K' | 'C';
  /** Values in the table are multiplied by this number. */
  scale: number;
  unit: Unit;
}
export interface ParseResult {
  points: Point[];
  errors: string[];
  warnings: string[];
  layout: 'wide' | 'transposed' | 'long' | null;
}

const MAX_POINTS = 5000;
const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** Reads a number as printed in a paper: "1.35 × 10−2", "8.71 (± 0.41) × 10− 2", "1,35". NaN if it is not one. */
export function parseNumber(raw: string, decimalComma = false): number {
  let s = raw
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUPER.indexOf(c)))
    .replace(/[−–—⁻‐‑]/g, '-')
    .replace(/[\s\u00a0\u2009\u202f]/g, '')
    .replace(/\(?±[^)×x*·]*\)?/g, '')
    .replace(/[*†‡]$/, '');
  if (decimalComma) s = s.replace(',', '.');
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:[×x*·]10\^?\(?([+-]?\d+)\)?)?$/i.exec(s);
  if (!m) return NaN;
  // Going through a decimal string avoids 1.35 * 10 ** -2 = 0.013500000000000002.
  if (m[2] === undefined) return Number(m[1]);
  return /e/i.test(m[1]) ? Number(m[1]) * 10 ** Number(m[2]) : Number(`${m[1]}e${m[2]}`);
}

const isMissing = (s: string) => /^(|-|–|—|n\/?a|nan|nd|n\.d\.)$/i.test(s.trim());

function splitRows(text: string): { cells: string[][]; lineNo: number[]; decimalComma: boolean } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const kept = lines.map((l, i) => ({ l, i: i + 1 })).filter(({ l }) => l.trim() && !l.trim().startsWith('#'));
  const all = (re: RegExp) => kept.length > 0 && kept.every(({ l }) => re.test(l.trim()));
  let split: (l: string) => string[];
  let decimalComma = false;
  if (kept.some(({ l }) => l.includes('\t'))) {
    split = (l) => l.split('\t');
    decimalComma = true;
  } else if (kept.some(({ l }) => l.includes(';'))) {
    split = (l) => l.split(';');
    decimalComma = true;
  } else if (kept.some(({ l }) => l.includes('|'))) {
    split = (l) => l.trim().replace(/^\||\|$/g, '').split('|');
    decimalComma = true;
  } else if (kept.some(({ l }) => l.includes(','))) split = splitCsv;
  else if (all(/\S\s{2,}\S/)) split = (l) => l.trim().split(/\s{2,}/);
  else split = (l) => l.trim().split(/\s+/);
  const unquote = (c: string) => c.trim().replace(/^"(.*)"$/, '$1').trim();
  const cells = kept.map(({ l }) => split(l).map(unquote));
  // Drop columns that are empty everywhere (trailing separators).
  const width = Math.max(0, ...cells.map((r) => r.length));
  const usedCols = Array.from({ length: width }, (_, j) => j).filter((j) => cells.some((r) => (r[j] ?? '') !== ''));
  return { cells: cells.map((r) => usedCols.map((j) => r[j] ?? '')), lineNo: kept.map((k) => k.i), decimalComma };
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  return out.concat(cur);
}

const T_HEADER = /^(t|temp|temperature)\b/i;
const W_HEADER = /^(w1?|w_1|m|mass|fraction|composition|phi|φ1?|f1?)\b/i;
const S_HEADER = /^(solvent|series|system|medium)\b/i;
const headerNumber = (s: string, dc: boolean) => parseNumber(s.replace(/^\s*[tw]1?\s*=/i, '').replace(/(°|º)?\s*[kc]\s*$/i, ''), dc);

export function parseTable(text: string, o: ParseOptions): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (m: string): ParseResult => ({ points: [], errors: [m], warnings, layout: null });
  if (!text.trim()) return fail('The table is empty.');
  const { cells, lineNo, decimalComma } = splitRows(text);
  if (!cells.length) return fail('The table is empty.');
  const num = (s: string) => parseNumber(s, decimalComma);
  const width = cells[0].length;
  if (width < 2) return fail('Only one column was found. Separate the columns with tabs, commas or semicolons.');

  // Is the first row a header? It is unless every cell reads as a plain number.
  const hasHeader = cells[0].some((c) => !Number.isFinite(num(c)));
  const header = hasHeader ? cells[0] : null;
  let rows = hasHeader ? cells.slice(1) : cells;
  let lines = hasHeader ? lineNo.slice(1) : lineNo;
  if (!rows.length) return fail('There is a header but no data below it.');

  const mixture = o.mode === 'mixture';
  const headerVals = header ? header.slice(1).map((h) => headerNumber(h, decimalComma)) : [];
  const allNumeric = headerVals.length > 0 && headerVals.every(Number.isFinite);
  const colT = header ? header.findIndex((h) => T_HEADER.test(h)) : -1;
  const colS = header ? header.findIndex((h, j) => j !== colT && (S_HEADER.test(h) || (mixture && W_HEADER.test(h)))) : -1;

  let layout = o.layout;
  if (layout === 'auto') {
    if (header) {
      if (colT >= 0 && colS >= 0 && width === 3) layout = 'long';
      else if (colT !== 0 && allNumeric && Math.max(...headerVals) > 1.5) layout = 'transposed';
      else layout = 'wide';
    } else layout = mixture && width === 3 ? 'long' : 'wide';
  }

  type Raw = { series: string; T: number; v: string; line: number; col: number };
  const raw: Raw[] = [];
  const bad = (line: number, what: string) => errors.push(`Line ${line}: ${what}`);
  let tempHint = '';
  if (layout === 'long') {
    if (width < 3) return fail('The long layout needs three columns: solvent (or w1), temperature and solubility.');
    let ti = colT;
    let si = colS;
    if (ti < 0) {
      const mean = Array.from({ length: 3 }, (_, j) => rows.reduce((s, r) => s + (num(r[j]) || 0), 0) / rows.length);
      ti = mean.indexOf(Math.max(...mean));
    }
    if (si < 0) si = [0, 1, 2].find((j) => j !== ti)!;
    const xi = [0, 1, 2].find((j) => j !== ti && j !== si)!;
    tempHint = header?.[ti] ?? '';
    let last = '';
    rows.forEach((r, k) => {
      if (r[si]) last = r[si]; // merged cells leave the name only on the first row
      const T = headerNumber(r[ti], decimalComma);
      if (!Number.isFinite(T)) return bad(lines[k], `“${r[ti]}” is not a temperature.`);
      raw.push({ series: last || 'Series 1', T, v: r[xi], line: lines[k], col: xi });
    });
  } else if (layout === 'transposed') {
    if (!header || !allNumeric) return fail('In this layout the first row must hold the temperatures.');
    tempHint = header.join(' ');
    rows.forEach((r, k) => headerVals.forEach((T, j) => raw.push({ series: r[0], T, v: r[j + 1], line: lines[k], col: j + 1 })));
  } else {
    tempHint = header?.[0] ?? '';
    rows.forEach((r, k) => {
      const T = headerNumber(r[0], decimalComma);
      if (!Number.isFinite(T)) return bad(lines[k], `“${r[0]}” is not a temperature.`);
      for (let j = 1; j < width; j++)
        raw.push({ series: header ? header[j] || `Series ${j}` : `Series ${j}`, T, v: r[j], line: lines[k], col: j });
    });
  }

  // Temperature unit
  let celsius = o.temperature === 'C';
  if (o.temperature === 'auto' && raw.length) {
    const lo = Math.min(...raw.map((r) => r.T));
    const hi = Math.max(...raw.map((r) => r.T));
    if (/°\s*c|º\s*c|\(c\)|\/\s*c\b|celsius/i.test(tempHint)) celsius = true;
    else if (hi < 200) {
      celsius = true;
      warnings.push('The temperatures were read as °C because they are all below 200. Set the unit if that is wrong.');
    } else if (lo < 200) return fail('Some temperatures are below 200 and others above. Check the first column, or set the temperature unit.');
  }
  if (header && header.some((h) => /10\s*\^?\s*[\d⁰¹²³⁴⁵⁶⁷⁸⁹−⁻-]+/.test(h) && !Number.isFinite(headerNumber(h, decimalComma))) && o.scale === 1)
    warnings.push('A column heading mentions a power of ten. If the values are scaled, set “Values are given as”.');

  const points: Point[] = [];
  let missing = 0;
  let maxW = 0;
  for (const r of raw) {
    if (isMissing(r.v ?? '')) {
      missing++;
      continue;
    }
    const v = num(r.v);
    const T = celsius ? r.T + 273.15 : r.T;
    if (!Number.isFinite(v)) {
      bad(r.line, `“${r.v}” is not a number.`);
      continue;
    }
    // Round away floating-point noise from the unit scale.
    const x = Number((v * o.scale).toPrecision(15));
    if (!(x > 0)) bad(r.line, `solubility must be above zero, found ${r.v}.`);
    else if (o.unit === 'x' && x >= 1) bad(r.line, `a mole fraction must be below 1, found ${r.v}. Check the unit or the power of ten.`);
    else if (!(T > 0)) bad(r.line, `the temperature ${r.T} is not possible.`);
    else {
      const w1 = mixture ? headerNumber(r.series, decimalComma) : NaN;
      if (mixture && !(w1 >= 0 && w1 <= 100)) {
        bad(r.line, `“${r.series}” is not a fraction of solvent 1. If these are solvent names, choose “Single solvents”.`);
        continue;
      }
      if (mixture) maxW = Math.max(maxW, w1);
      points.push({ series: r.series, w1, T: Number(T.toFixed(6)), x });
    }
  }
  if (mixture && maxW > 1) {
    warnings.push('Compositions above 1 were read as percentages.');
    for (const p of points) p.w1 = Number((p.w1 / 100).toPrecision(12));
  }
  const names = [...new Set(points.map((p) => p.series))];
  if (!mixture && names.length > 2 && names.every((n) => num(n) >= 0 && num(n) <= 1))
    warnings.push('The series names look like solvent fractions. Choose “Mixtures of two solvents” to fit the mixture models too.');
  if (layout === 'wide' && header && new Set(header.slice(1)).size < header.length - 1)
    warnings.push('Two columns have the same heading. They were treated as repeat measurements.');
  if (missing) warnings.push(`${missing} empty cell${missing > 1 ? 's were' : ' was'} skipped.`);
  if (points.length > MAX_POINTS) return fail(`The table has ${points.length} values. The limit is ${MAX_POINTS}.`);
  if (!points.length && !errors.length) errors.push('No solubility values were found.');
  if (errors.length > 8) errors.splice(8, errors.length, `…and ${errors.length - 8} more problems.`);
  return { points: errors.length ? [] : points, errors, warnings, layout };
}

/** Molar masses (g/mol) of common solvents, from standard atomic weights. */
export const SOLVENT_MASS: Record<string, number> = {
  water: 18.015, methanol: 32.042, ethanol: 46.069, 'n-propanol': 60.096, '1-propanol': 60.096, isopropanol: 60.096,
  '2-propanol': 60.096, 'n-butanol': 74.123, '1-butanol': 74.123, isobutanol: 74.123, '2-butanol': 74.123, acetone: 58.08,
  '2-butanone': 72.107, acetonitrile: 41.053, 'ethyl acetate': 88.106, 'methyl acetate': 74.079, 'n-propyl acetate': 102.133,
  'isopropyl acetate': 102.133, 'butyl acetate': 116.16, toluene: 92.141, 'n-hexane': 86.178, cyclohexane: 84.162, 'n-heptane': 100.205,
  '1,4-dioxane': 88.106, tetrahydrofuran: 72.107, thf: 72.107, dmf: 73.095, dmso: 78.13, dichloromethane: 84.93, chloroform: 119.37,
  'acetic acid': 60.052, 'ethylene glycol': 62.068, 'propylene glycol': 76.095, 'n-methyl-2-pyrrolidone': 99.133, nmp: 99.133,
};

/** g solute per 100 g solvent → mole fraction. `massFractions` pairs each solvent's mass fraction with its molar mass. */
export function massRatioToMoleFraction(gPer100g: number, soluteM: number, massFractions: [number, number][]): number {
  const solute = gPer100g / soluteM;
  return solute / (solute + massFractions.reduce((s, [w, M]) => s + (100 * w) / M, 0));
}
