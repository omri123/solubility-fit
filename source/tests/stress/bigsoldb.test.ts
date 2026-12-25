import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { fitApelblat, fitLambdaH, fitVantHoff, lambdaHValue } from '../../src/engine/models';

/** Runs the series models on every temperature series of BigSolDB. Needs `npm run fetch-data` first. */
const file = new URL('../../data/BigSolDBv2.0.csv', import.meta.url);

test.skipIf(!existsSync(file))('BigSolDB: every series fits without failure', () => {
  const [head, ...lines] = readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  const at = (n: string) => cols.indexOf(n);
  const groups = new Map<string, [number, number][]>();
  for (const l of lines) {
    const c = [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1]);
    const T = Number(c[at('Temperature_K')]);
    const x = Number(c[at('Solubility(mole_fraction)')]);
    if (!(T > 0 && x > 0 && x < 1)) continue;
    const key = [c[at('SMILES_Solute')], c[at('Solvent')], c[at('Source')]].join('|');
    (groups.get(key) ?? groups.set(key, []).get(key)!).push([T, x]);
  }
  const n = { series: 0, vanthoff: 0, apelblat: 0, lambdah: 0, checked: 0 };
  const refused = new Map<string, number>();
  const rad: Record<string, number[]> = { vanthoff: [], apelblat: [], lambdah: [] };
  let worse = 0;
  let i = 0;
  for (const g of groups.values()) {
    if (new Set(g.map((p) => p[0])).size < 5) continue;
    n.series++;
    const T = g.map((p) => p[0]);
    const x = g.map((p) => p[1]);
    // The melting points are not in the dataset; a plausible stand-in exercises the solver.
    const Tm = Math.max(...T) + 100;
    const out = { vanthoff: fitVantHoff(T, x, 'ln'), apelblat: fitApelblat(T, x, 'ln'), lambdah: fitLambdaH(T, x, 'ln', Tm) };
    for (const [id, o] of Object.entries(out)) {
      if (!o.ok) {
        const k = `${id}: ${o.reason}`;
        refused.set(k, (refused.get(k) ?? 0) + 1);
        continue;
      }
      n[id as 'vanthoff']++;
      rad[id].push(o.fit.stats.rad);
      expect(o.fit.params.every((p) => Number.isFinite(p.value) && Number.isFinite(p.se))).toBe(true);
    }
    if (out.vanthoff.ok && out.apelblat.ok) expect(out.apelblat.fit.rss).toBeLessThanOrEqual(out.vanthoff.fit.rss * (1 + 1e-9) + 1e-20);
    if (out.lambdah.ok && i++ % 20 === 0) {
      // Independent brute force: a fine grid over ln λ, with h minimised by golden section.
      n.checked++;
      const rss = (l: number, lh: number) => T.reduce((s, t, k) => s + (Math.log(lambdaHValue(Math.exp(l), Math.exp(lh), t, Tm)) - Math.log(x[k])) ** 2, 0);
      let best = Infinity;
      for (let l = -10; l <= 10; l += 0.1) {
        let [a, b] = [-2, 16];
        for (let k = 0; k < 50; k++) {
          const [c, d] = [b - 0.618 * (b - a), a + 0.618 * (b - a)];
          if (rss(l, c) < rss(l, d) || !Number.isFinite(rss(l, d))) b = d;
          else a = c;
        }
        best = Math.min(best, rss(l, (a + b) / 2));
      }
      if (out.lambdah.fit.rss > best * (1 + 1e-6) + 1e-12) worse++;
    }
  }
  const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)].toFixed(2);
  console.log(JSON.stringify(n), Object.fromEntries(refused), 'median RAD %:', Object.fromEntries(Object.entries(rad).map(([k, v]) => [k, median(v)])), `λh worse than brute force: ${worse}`);
  expect(n.vanthoff).toBe(n.series);
  expect(n.apelblat).toBe(n.series);
  expect(worse).toBe(0);
}, 600_000);
