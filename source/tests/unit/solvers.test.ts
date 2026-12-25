import { expect, test } from 'vitest';
import { leastSquares, levenbergMarquardt } from '../../src/engine/linalg';
import { fTail, tCritical } from '../../src/engine/stats';
import { read, relErr } from './helpers';
import ref from './reference.json';

/** Digits of agreement with the certified value (NIST's log relative error). */
const digits = (a: number, c: number) => -Math.log10(Math.max(relErr(a, c), 1e-16));
const data = (file: string, from: number) =>
  read(`reference/nist/${file}`).split(/\r?\n/).slice(from - 1).filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map(Number));

test('V1: NIST Longley, at least 7 digits', () => {
  const rows = data('Longley.dat', 61);
  expect(rows).toHaveLength(16);
  const text = read('reference/nist/Longley.dat');
  const certified = [...text.matchAll(/^\s+B(\d)\s+(\S+)\s+(\S+)\s*$/gm)].map((m) => [Number(m[2]), Number(m[3])]);
  expect(certified).toHaveLength(7);
  const sol = leastSquares(rows.map((r) => [1, ...r.slice(1)]), rows.map((r) => r[0]))!;
  const s2 = sol.rss / (16 - 7);
  const worst = Math.min(...certified.map(([b], j) => digits(sol.beta[j], b)));
  const worstSe = Math.min(...certified.map(([, se], j) => digits(Math.sqrt(s2 * sol.xtxInv[j][j]), se)));
  console.log(`V1 Longley: coefficients ${worst.toFixed(1)} digits, standard errors ${worstSe.toFixed(1)} digits`);
  expect(worst).toBeGreaterThanOrEqual(7);
});

const problems: [string, number, (b: number[], x: number) => number][] = [
  ['Misra1a.dat', 61, (b, x) => b[0] * (1 - Math.exp(-b[1] * x))],
  ['MGH09.dat', 61, (b, x) => (b[0] * (x * x + x * b[1])) / (x * x + x * b[2] + b[3])],
];
for (const [file, from, f] of problems)
  for (const start of [0, 1])
    test(`V2: NIST ${file}, start ${start + 1}, at least 6 digits`, () => {
      const rows = data(file, from);
      const table = [...read(`reference/nist/${file}`).matchAll(/^\s*b\d\s*=\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/gm)].map((m) => m.slice(1).map(Number));
      const sol = levenbergMarquardt((b) => rows.map((r) => f(b, r[1])), rows.map((r) => r[0]), table.map((t) => t[start]))!;
      const worst = Math.min(...table.map((t, j) => digits(sol.params[j], t[2])));
      console.log(`V2 ${file} start ${start + 1}: ${worst.toFixed(1)} digits`);
      expect(worst).toBeGreaterThanOrEqual(6);
    });

test('t and F distributions agree with scipy', () => {
  for (const [df, v] of Object.entries(ref.tCritical)) expect(relErr(tCritical(Number(df)), v)).toBeLessThan(1e-9);
  for (const [F, a, b, p] of ref.fTail) expect(relErr(fTail(F, a, b), p)).toBeLessThan(1e-9);
});
