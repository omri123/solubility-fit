import { expect, test } from 'vitest';
import { analyze, type AnalysisOptions, type Point } from '../../src/engine/analyze';
import { fitApelblat } from '../../src/engine/models';
import { summarize } from '../../src/ui/summary';
import { comparisonTable, dataTable, mixtureTables, parameterTables, thermoTable, toCsv, toLatex } from '../../src/ui/tables';

const o: AnalysisOptions = { mode: 'pure', objective: 'ln', Tm: 400, moleFraction: true };
const pts = (series: string, T: number[], f: (t: number) => number, w1 = NaN): Point[] => T.map((t) => ({ series, w1, T: t, x: f(t) }));
const T5 = [298.15, 303.15, 308.15, 313.15, 318.15];
const vh = (t: number) => Math.exp(5 - 3000 / t);

/** Everything the page would show, so that no path throws or prints NaN. */
function show(p: Point[], options: Partial<AnalysisOptions> = {}) {
  const a = analyze(p, { ...o, ...options });
  const tables = [comparisonTable(a), ...mixtureTables(a), ...parameterTables(a, 'Solvent'), thermoTable(a, 'Solvent'), dataTable(a, 'Solvent')].filter((t) => t !== null);
  const s = summarize(a);
  const text = JSON.stringify([s, tables.map((t) => [t.rows, t.notes, toCsv(t), toLatex(t)])]);
  expect(text).not.toMatch(/NaN|undefined|Infinity/);
  return { a, s };
}

test('too few points, repeated temperatures, constant and falling solubility', () => {
  for (const objective of ['ln', 'x'] as const) {
    show(pts('A', [298.15], vh), { objective });
    show(pts('A', [298.15, 303.15], vh), { objective });
    show(pts('A', T5.slice(0, 3), vh), { objective });
    show(pts('A', [298.15, 298.15, 298.15, 298.15, 298.15], vh), { objective });
    show(pts('A', T5, () => 0.01), { objective });
    show(pts('A', T5, (t) => vh(596 - t)), { objective });
    show([...pts('A', T5, vh), ...pts('A', T5, (t) => vh(t) * 1.02)], { objective });
    show(pts('A', T5, vh), { objective, Tm: 310 });
    show(pts('A', T5, vh), { objective, Tm: null, moleFraction: false });
  }
});

test('one short series does not hide the others', () => {
  const { a, s } = show([...pts('Long', T5, (t) => vh(t) * (1 + 0.01 * Math.sin(t))), ...pts('Short', [298.15, 303.15], vh)]);
  expect(a.ranking.seriesUsed).toBe(1);
  expect(s.cautions.join()).toContain('Short');
});

test('five temperatures, one solvent: AICc is undefined for Apelblat, so leave-one-out decides', () => {
  const { a, s } = show(pts('A', T5, (t) => vh(t) * (1 + 0.01 * Math.sin(7 * t))));
  expect(a.ranking.criterion).toBe('leave-one-out error');
  expect(s.cautions.join()).toContain('leave-one-out');
});

test('mixtures: missing pure solvent, other temperatures, few compositions', () => {
  const mix = (w: number, T = T5) => pts(String(w), T, (t) => vh(t) * Math.exp(-2 * w + (w * (1 - w) * 500) / t), w);
  const m = { mode: 'mixture' as const };
  expect(show([...mix(0), ...mix(0.5)], m).a.mixture!.problem).toMatch(/pure solvents/);
  expect(show([...mix(0), ...mix(1)], m).a.mixture!.problem).toMatch(/no mixture/);
  expect(show([...mix(0), ...mix(0.5), ...mix(1)], m).a.mixture!.ja[2].outcome.ok).toBe(false);
  const shifted = show([...mix(0), ...mix(0.3, T5.map((t) => t + 2)), ...mix(1)], m).a.mixture!;
  expect(shifted.ja).toEqual([]);
  expect(shifted.javh[0].outcome.ok).toBe(true);
});

test('a spreadsheet formula in a solvent name is defused in the CSV', () => {
  const a = analyze(pts('=HYPERLINK("x")', T5, vh), o);
  expect(toCsv(dataTable(a, 'Solvent'))).toContain(`"'=HYPERLINK(""x"")"`);
});

test('the closed-form leave-one-out error equals explicit refits', () => {
  const T = [...T5, 323.15, 328.15];
  const x = T.map((t) => vh(t) * (1 + 0.02 * Math.sin(7 * t)));
  const fit = (t: number[], y: number[]) => { const f = fitApelblat(t, y, 'ln'); if (!f.ok) throw new Error(f.reason); return f.fit; };
  const refit = T.map((t, i) => {
    const [A, B, C] = fit(T.filter((_, k) => k !== i), x.filter((_, k) => k !== i)).params.map((p) => p.value);
    return Math.abs(Math.exp(A + B / t + C * Math.log(t)) - x[i]) / x[i];
  });
  expect(fit(T, x).looRad).toBeCloseTo((100 * refit.reduce((a, b) => a + b)) / T.length, 6);
});
