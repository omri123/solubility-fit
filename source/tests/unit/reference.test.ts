import { expect, test } from 'vitest';
import type { ModelFit } from '../../src/engine/models';
import { analyzeSample, fitOf, relErr } from './helpers';
import ref from './reference.json';

type Ref = { params: number[]; se: number[]; rss: number; rad: number; rmsd: number };
const worst = { params: 0, se: 0, rad: 0 };
let compared = 0;

function compare(fit: ModelFit, r: Ref, label: string) {
  compared++;
  fit.params.forEach((p, j) => {
    worst.params = Math.max(worst.params, relErr(p.value, r.params[j]));
    worst.se = Math.max(worst.se, relErr(p.se, r.se[j]));
    expect(relErr(p.value, r.params[j]), `${label} ${p.name}`).toBeLessThan(1e-5);
    expect(relErr(p.se, r.se[j]), `${label} se ${p.name}`).toBeLessThan(1e-3);
  });
  worst.rad = Math.max(worst.rad, Math.abs(fit.stats.rad - r.rad));
  expect(Math.abs(fit.stats.rad - r.rad), `${label} RAD`).toBeLessThan(1e-5);
  expect(relErr(fit.stats.rmsd, r.rmsd), `${label} RMSD`).toBeLessThan(1e-5);
}

test('V3: series models agree with scipy on every sample', () => {
  for (const e of ref.series) {
    const a = analyzeSample(e.sample, e.objective as 'ln' | 'x');
    const s = a.series.find((q) => q.name === e.series || q.w1 === Number(e.series))!;
    for (const id of ['vanthoff', 'apelblat', 'lambdah'] as const) {
      const r = (e as unknown as Record<string, Ref | undefined>)[id];
      if (r) compare(fitOf(s.fits[id]), r, `${e.sample} ${e.series} ${e.objective} ${id}`);
    }
  }
});

test('V3: mixture models agree with scipy on every sample', () => {
  for (const e of ref.mixture) {
    const m = analyzeSample(e.sample, e.objective as 'ln' | 'x').mixture!;
    compare(fitOf((e.vh ? m.javh : m.ja)[e.terms - 1].outcome), e.fit, `${e.sample} ${e.objective} ${e.vh} ${e.terms}`);
  }
  console.log(`V3: ${compared} fits; worst relative error: parameters ${worst.params.toExponential(1)}, standard errors ${worst.se.toExponential(1)}; worst RAD difference ${worst.rad.toExponential(1)}`);
});
