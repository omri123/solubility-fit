import { afterAll, expect, test } from 'vitest';
import { analyzeSample, fitOf, relErr } from './helpers';
import { leastSquares } from '../../src/engine/linalg';
import { R } from '../../src/engine/models';
import type { Analysis, MixtureResult } from '../../src/engine/analyze';
import published from './published.json';

type Entry = { p: number[]; rad?: number };
type Paper = Partial<Record<'vanthoff' | 'apelblat' | 'lambdah', Record<string, Entry>>> & {
  thermo?: Record<string, number[]>; ja?: Entry; javh?: Entry;
};
const analyzeMemo = new Map<MixtureResult, Analysis>();
const papers = published as unknown as Record<string, Paper>;
const verbose = !!process.env.SHOW;
const log = (...a: unknown[]) => verbose && console.log(...a);
const findSeries = (sample: string, key: string, objective: 'ln' | 'x' = 'ln') =>
  analyzeSample(sample, objective).series.find((q) => q.name === key || q.w1 === Number(key))!;

/**
 * Values that miss the target of SPEC section 5 for a reason shown in docs/VALIDATION.md.
 * The resveratrol J terms fit the paper's own data worse than no J term at all (tested below).
 */
const NOT_REPRODUCIBLE = new Set(['V6 resveratrol-pg-water.csv ja', 'V6 resveratrol-pg-water.csv javh']);

/** Relative error that rounding to 3 significant figures can leave in x. */
const rounding = (x: number) => (0.5 * 10 ** (Math.floor(Math.log10(x) + 1e-9) - 2)) / x;
/** Largest change of the van't Hoff slope that rounding of the printed solubilities can cause. */
function slopeBound(T: number[], x: number[]): number {
  const m = T.reduce((q, t) => q + 1 / t, 0) / T.length;
  const u = T.map((t) => 1 / t - m);
  const uu = u.reduce((q, v) => q + v * v, 0);
  return x.reduce((q, v, i) => q + (Math.abs(u[i]) / uu) * rounding(v), 0);
}

/** The same bound for the J terms: the linear map from ln x to J, applied to the rounding errors. */
function termBound(m: MixtureResult, terms: number): number[] {
  const a = analyzeMemo.get(m)!;
  const pure = [a.series.find((s) => s.w1 === 1)!, a.series.find((s) => s.w1 === 0)!];
  const X = m.points.map((p) => Array.from({ length: terms }, (_, i) => ((p.w1 * (1 - p.w1)) / p.T) * (2 * p.w1 - 1) ** i));
  const solve = (y: number[]) => leastSquares(X, y)!.beta.map(Math.abs);
  const total = new Array<number>(terms).fill(0);
  const add = (y: number[], size: number) => solve(y).forEach((v, j) => (total[j] += v * size));
  m.points.forEach((p, i) => add(m.points.map((_, k) => (k === i ? 1 : 0)), rounding(p.x)));
  pure.forEach((s, side) =>
    s.T.forEach((T, i) => add(m.points.map((p) => (p.T === T ? (side === 0 ? p.w1 : 1 - p.w1) : 0)), rounding(s.x[i]))));
  return total;
}

const count = { met: 0, rounding: 0, notReproducible: 0 };
const misses: string[] = [];
/** `explained` is true when rounding of the printed data can account for the whole difference. */
const check = (id: string, ok: boolean, detail: string, explained = false) => {
  if (ok) count.met++;
  else if (explained) count.rounding++;
  else if (NOT_REPRODUCIBLE.has(id)) count.notReproducible++;
  else misses.push(`${id}: ${detail}`);
  log(ok ? 'ok  ' : explained ? 'ROUNDING' : 'MISS', id, detail);
};
afterAll(() => console.log(`Published values: ${count.met} meet the target, ${count.rounding} are outside it but within data rounding, ${count.notReproducible} not reproducible`));

for (const [sample, paper] of Object.entries(papers))
  test(`published values: ${sample}`, () => {
    misses.length = 0;
    for (const [key, e] of Object.entries(paper.vanthoff ?? {})) {
      const s = findSeries(sample, key);
      const fit = fitOf(s.fits.vanthoff);
      const d = relErr(fit.params[1].value, e.p[1]);
      check(`V4 ${sample} ${key}`, d <= 0.01, `B ${fit.params[1].value.toFixed(1)} vs ${e.p[1]} (${(100 * d).toFixed(2)}%), A ${fit.params[0].value.toFixed(3)} vs ${e.p[0]}, RAD ${fit.stats.rad.toFixed(2)} vs ${e.rad}`,
        Math.abs(fit.params[1].value - e.p[1]) <= slopeBound(s.T, s.x));
    }
    for (const id of ['apelblat', 'lambdah'] as const)
      for (const [key, e] of Object.entries(paper[id] ?? {})) {
        const s = findSeries(sample, key);
        const fit = fitOf(s.fits[id]);
        // Papers without a RAD: compute it from their printed coefficients.
        const theirs = e.rad ?? (100 * s.T.reduce((q, T, i) => q + Math.abs(Math.exp(e.p[0] + e.p[1] / T + e.p[2] * Math.log(T)) - s.x[i]) / s.x[i], 0)) / s.T.length;
        check(`V5 ${sample} ${id} ${key}`, fit.stats.rad <= theirs + 0.1, `RAD ${fit.stats.rad.toFixed(3)} vs ${theirs.toFixed(3)}; ${fit.params.map((p) => p.value.toPrecision(6))} vs ${e.p}`);
      }
    for (const [key, [dH, dG, dS]] of Object.entries(paper.thermo ?? {})) {
      const s = findSeries(sample, key);
      const t = s.thermo!;
      const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01 * Math.abs(b), 0.05);
      check(`V7 ${sample} ${key}`, near(t.dH, dH) && near(t.dG, dG), `ΔH ${t.dH.toFixed(3)} vs ${dH}, ΔG ${t.dG.toFixed(3)} vs ${dG}, ΔS ${t.dS.toFixed(2)} vs ${dS}`,
        near(t.dG, dG) && Math.abs(t.dH - dH) <= (R / 1000) * slopeBound(s.T, s.x) + 0.005);
    }
    const m = analyzeSample(sample).mixture;
    if (m) analyzeMemo.set(m, analyzeSample(sample));
    for (const id of ['ja', 'javh'] as const) {
      const e = paper[id];
      if (!e || !m) continue;
      const { outcome, radAll } = m[id][e.p.length - 1];
      const fit = fitOf(outcome);
      const ok = fit.params.every((p, j) => relErr(p.value, e.p[j]) <= 0.02) && (e.rad === undefined || Math.abs(radAll - e.rad) <= 0.2);
      check(`V6 ${sample} ${id}`, ok, `J ${fit.params.map((p) => p.value.toFixed(2))} vs ${e.p}; MRD (all points) ${radAll.toFixed(2)} vs ${e.rad}`,
        fit.params.every((p, j) => Math.abs(p.value - e.p[j]) <= Math.max(0.02 * Math.abs(e.p[j]), termBound(m, e.p.length)[j])) && (e.rad === undefined || Math.abs(radAll - e.rad) <= 0.2));
    }
    expect(misses).toEqual([]);
  });

test('the printed resveratrol J term fits the paper’s own data worse than no J term', () => {
  const m = analyzeSample('resveratrol-pg-water.csv').mixture!;
  const rad = (J: number) =>
    (100 / m.points.length) * m.points.reduce((q, p, i) => q + Math.abs((m.baseline!.calc[i] * Math.exp((p.w1 * (1 - p.w1) * J) / p.T)) / p.x - 1), 0);
  const ours = fitOf(m.ja[0].outcome).params[0].value;
  log(`resveratrol: RAD with J = 83.2: ${rad(83.2).toFixed(2)}%, with no J: ${rad(0).toFixed(2)}%, with J = ${ours.toFixed(1)}: ${rad(ours).toFixed(2)}%`);
  expect(rad(83.2)).toBeGreaterThan(rad(0));
  expect(rad(ours)).toBeLessThan(rad(0));
});
