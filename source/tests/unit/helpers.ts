import { readFileSync } from 'node:fs';
import { analyze, type AnalysisOptions, type Analysis } from '../../src/engine/analyze';
import { parseTable } from '../../src/engine/parse';
import type { FitOutcome, ModelFit } from '../../src/engine/models';

export const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const cache = new Map<string, Analysis>();

export function analyzeSample(name: string, objective: 'ln' | 'x' = 'ln', extra: Partial<AnalysisOptions> = {}): Analysis {
  const key = JSON.stringify([name, objective, extra]);
  const hit = cache.get(key);
  if (hit) return hit;
  const text = read(`samples/${name}`);
  const mode = text.startsWith('w1') ? 'mixture' : 'pure';
  const parsed = parseTable(text, { mode, layout: 'auto', temperature: 'auto', scale: 1, unit: 'x' });
  if (parsed.errors.length) throw new Error(parsed.errors.join('\n'));
  const result = analyze(parsed.points, { mode, objective, Tm: name.startsWith('omeprazole') ? 392.15 : null, moleFraction: true, ...extra });
  cache.set(key, result);
  return result;
}

export function fitOf(o: FitOutcome): ModelFit {
  if (!o.ok) throw new Error(o.reason);
  return o.fit;
}
export const relErr = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
