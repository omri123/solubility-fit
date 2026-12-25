import { expect, test } from 'vitest';
import { analyze, type Point } from '../../src/engine/analyze';
import { fitApelblat, fitLambdaH, fitVantHoff, lambdaHValue, type FitOutcome, type Objective } from '../../src/engine/models';
import { fitOf, relErr } from './helpers';

const T = [278.15, 283.15, 288.15, 293.15, 298.15, 303.15, 308.15, 313.15, 318.15];
const Tm = 420;
type Case = [string, number[], (t: number) => number, (T: number[], x: number[], o: Objective) => FitOutcome];
const cases: Case[] = [
  ['van’t Hoff', [6.5, -3400], (t) => Math.exp(6.5 - 3400 / t), fitVantHoff],
  ['Apelblat', [-85.2, 850, 13.1], (t) => Math.exp(-85.2 + 850 / t + 13.1 * Math.log(t)), fitApelblat],
  ['λh', [0.8, 4200], (t) => lambdaHValue(0.8, 4200, t, Tm), (t, x, o) => fitLambdaH(t, x, o, Tm)],
];

for (const [name, truth, f, fit] of cases)
  for (const objective of ['ln', 'x'] as const)
    test(`V8: ${name} recovers exact data (${objective})`, () => {
      const r = fitOf(fit(T, T.map(f), objective));
      r.params.forEach((p, j) => expect(relErr(p.value, truth[j]), p.name).toBeLessThan(1e-6));
    });

test('V8: the mixture models recover exact data', () => {
  const [A1, B1, A2, B2] = [4, -2500, 1.5, -4200];
  const J = [620, -210, 95];
  const points: Point[] = [];
  for (let k = 0; k <= 10; k++)
    for (const t of T) {
      const w = k / 10;
      const ex = J.reduce((s, j, i) => s + j * (2 * w - 1) ** i, 0);
      points.push({ series: String(w), w1: w, T: t, x: Math.exp(w * (A1 + B1 / t) + (1 - w) * (A2 + B2 / t) + (w * (1 - w) * ex) / t) });
    }
  for (const objective of ['ln', 'x'] as const) {
    const m = analyze(points, { mode: 'mixture', objective, Tm: null, moleFraction: true }).mixture!;
    for (const set of [m.ja, m.javh]) fitOf(set[2].outcome).params.forEach((p, j) => expect(relErr(p.value, J[j])).toBeLessThan(1e-6));
    expect(m.suggestedTerms).toBe(3);
  }
});

/** Small seeded generator (mulberry32), so the simulation is repeatable. */
function rng(seed: number) {
  const u = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

test('V8: 95% intervals cover the truth 93–97% of the time', () => {
  const runs = 4000;
  for (const [name, truth, f, fit] of cases) {
    const normal = rng(20261225);
    const hits = truth.map(() => 0);
    let used = 0;
    for (let i = 0; i < runs; i++) {
      const out = fit(T, T.map((t) => f(t) * Math.exp(0.01 * normal())), 'ln');
      if (!out.ok) continue;
      used++;
      out.fit.params.forEach((p, j) => (hits[j] += p.ci[0] <= truth[j] && truth[j] <= p.ci[1] ? 1 : 0));
    }
    console.log(`V8 coverage, ${name}: ${hits.map((h) => ((100 * h) / used).toFixed(1) + '%').join(', ')} in ${used} of ${runs} runs`);
    expect(used).toBeGreaterThan(0.99 * runs);
    for (const h of hits) {
      expect(h / used).toBeGreaterThan(0.93);
      expect(h / used).toBeLessThan(0.97);
    }
  }
}, 120_000);
