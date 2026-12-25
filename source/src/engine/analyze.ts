import {
  apelblatVsVantHoff, fitApelblat, fitLambdaH, fitVantHoff, lambdaHValue, logLinearFit, thermodynamics,
  type FitOutcome, type ModelFit, type Objective, type SeriesModelId, type Thermo,
} from './models';
import { aicc, fitStats, type FitStats } from './stats';

/** One measured value. `w1` is the fraction of solvent 1 (NaN for pure-solvent tables). */
export interface Point { series: string; w1: number; T: number; x: number }

export interface AnalysisOptions {
  mode: 'pure' | 'mixture';
  objective: Objective;
  Tm: number | null;
  /** False for units such as g/L: λh, ΔG and ΔS then have no meaning. */
  moleFraction: boolean;
}

export const MODEL_NAMES: Record<SeriesModelId, string> = {
  vanthoff: 'van’t Hoff', apelblat: 'Modified Apelblat', lambdah: 'Buchowski λh',
};
export const MODEL_IDS: SeriesModelId[] = ['vanthoff', 'apelblat', 'lambdah'];

export interface SeriesResult {
  name: string;
  w1: number;
  T: number[];
  x: number[];
  fits: Record<SeriesModelId, FitOutcome>;
  /** p-value of the F-test of Apelblat against van't Hoff; NaN if not available. */
  pApelblat: number;
  thermo: Thermo | null;
}

export interface ModelSummary {
  id: SeriesModelId;
  /** Mean over all points of the series that every compared model could fit. */
  rad: number;
  rmsd: number;
  looRad: number;
  aicc: number;
  k: number;
}

export interface Ranking {
  models: ModelSummary[];
  seriesUsed: number;
  points: number;
  criterion: 'AICc' | 'leave-one-out error' | 'none';
  suggested: SeriesModelId | null;
  /** Models that score about as well as the suggested one. */
  close: SeriesModelId[];
}

export interface MixtureFit {
  id: string;
  label: string;
  terms: number;
  outcome: FitOutcome;
  /** RAD over mixtures and pure solvents together, the convention of some papers. Lower, because the pure solvents are inputs. */
  radAll: number;
}

export interface MixtureResult {
  points: Point[];
  skipped: number;
  baseline: { calc: number[]; stats: FitStats } | null;
  ja: MixtureFit[];
  javh: MixtureFit[];
  /** van't Hoff coefficients of the pure solvents used by the second model. */
  pure: { A1: number; B1: number; A2: number; B2: number } | null;
  suggestedTerms: number;
  problem: string | null;
}

export interface Analysis {
  options: AnalysisOptions;
  series: SeriesResult[];
  ranking: Ranking;
  mixture: MixtureResult | null;
}

export function analyze(points: Point[], options: AnalysisOptions): Analysis {
  const groups = new Map<string, Point[]>();
  for (const p of points) {
    const key = options.mode === 'mixture' ? String(p.w1) : p.series;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
  }
  let list = [...groups.values()];
  if (options.mode === 'mixture') list = list.sort((a, b) => a[0].w1 - b[0].w1);
  const series = list.map((g): SeriesResult => {
    const sorted = g.slice().sort((a, b) => a.T - b.T);
    const T = sorted.map((p) => p.T);
    const x = sorted.map((p) => p.x);
    const vanthoff = fitVantHoff(T, x, options.objective);
    const apelblat = fitApelblat(T, x, options.objective);
    const lambdah: FitOutcome = options.moleFraction
      ? fitLambdaH(T, x, options.objective, options.Tm)
      : { ok: false, reason: 'needs mole fractions' };
    return {
      name: options.mode === 'mixture' ? `w1 = ${g[0].w1}` : g[0].series,
      w1: g[0].w1, T, x,
      fits: { vanthoff, apelblat, lambdah },
      pApelblat: vanthoff.ok && apelblat.ok ? apelblatVsVantHoff(vanthoff.fit, apelblat.fit) : NaN,
      thermo: thermodynamics(T, x),
    };
  });
  return {
    options, series,
    ranking: rank(series, options.objective),
    mixture: options.mode === 'mixture' ? analyzeMixture(series, options.objective) : null,
  };
}

/** Compares the models over all series together, with one common error variance. */
export function rank(series: SeriesResult[], objective: Objective = 'ln'): Ranking {
  // Errors in x are divided by the size of x, or the most soluble series would decide alone.
  const size = (s: SeriesResult) => (objective === 'x' ? s.x.reduce((q, v) => q + v * v, 0) / s.x.length : 1);
  // A model that fits no series (λh without a melting point, for example) is left out.
  const ids = MODEL_IDS.filter((id) => series.some((s) => s.fits[id].ok));
  const used = series.filter((s) => ids.every((id) => s.fits[id].ok));
  const points = used.reduce((s, r) => s + r.x.length, 0);
  if (!used.length || !ids.length)
    return { models: [], seriesUsed: 0, points: 0, criterion: 'none', suggested: null, close: [] };
  const models = ids.map((id): ModelSummary => {
    const fits = used.map((s) => (s.fits[id] as { fit: ModelFit }).fit);
    const pooled = (get: (f: ModelFit) => number) => fits.reduce((s, f) => s + get(f) * f.stats.n, 0) / points;
    const k = fits.reduce((s, f) => s + f.params.length, 0) + 1;
    return {
      id, k,
      rad: pooled((f) => f.stats.rad),
      rmsd: Math.sqrt(pooled((f) => f.stats.rmsd ** 2)),
      looRad: pooled((f) => f.looRad),
      aicc: aicc(fits.reduce((s, f, i) => s + f.rss / size(used[i]), 0), points, k),
    };
  });
  if (models.length < 2)
    return { models, seriesUsed: used.length, points, criterion: 'none', suggested: models[0].id, close: [] };
  const useAicc = models.every((m) => Number.isFinite(m.aicc));
  const useLoo = models.every((m) => Number.isFinite(m.looRad));
  if (!useAicc && !useLoo)
    return { models, seriesUsed: used.length, points, criterion: 'none', suggested: null, close: [] };
  const score = (m: ModelSummary) => (useAicc ? m.aicc : m.looRad);
  const best = Math.min(...models.map(score));
  // Within 2 AICc units, or 10% of the leave-one-out error, models count as equal.
  const near = models.filter((m) => score(m) <= (useAicc ? best + 2 : best * 1.1));
  const suggested = near.slice().sort((a, b) => a.k - b.k || score(a) - score(b))[0];
  return {
    models, seriesUsed: used.length, points,
    criterion: useAicc ? 'AICc' : 'leave-one-out error',
    suggested: suggested.id,
    close: near.filter((m) => m.id !== suggested.id).map((m) => m.id),
  };
}

const T_TOLERANCE = 0.11; // K: pure and mixed solvents count as measured at the same temperature

function analyzeMixture(series: SeriesResult[], objective: Objective): MixtureResult {
  const empty = (problem: string): MixtureResult => ({
    points: [], skipped: 0, baseline: null, ja: [], javh: [], pure: null, suggestedTerms: 0, problem,
  });
  const s1 = series.find((s) => s.w1 === 1);
  const s2 = series.find((s) => s.w1 === 0);
  if (!s1 || !s2)
    return empty('The mixture models need the solubility in both pure solvents (w1 = 0 and w1 = 1).');
  const mixed = series.filter((s) => s.w1 > 0 && s.w1 < 1);
  if (!mixed.length) return empty('The table has no mixture between the two pure solvents.');

  /** Geometric mean of ln x at temperature T, over replicates. */
  const lnPure = (s: SeriesResult, T: number) => {
    const v = s.x.filter((_, i) => Math.abs(s.T[i] - T) <= T_TOLERANCE).map(Math.log);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
  };
  const all = mixed.flatMap((s) => s.T.map((T, i): Point => ({ series: s.name, w1: s.w1, T, x: s.x[i] })));
  const ideal = all.map((p) => p.w1 * lnPure(s1, p.T) + (1 - p.w1) * lnPure(s2, p.T));
  const keep = ideal.map(Number.isFinite);
  const points = all.filter((_, i) => keep[i]);
  const offset = ideal.filter((_, i) => keep[i]);
  const design = (pts: Point[], terms: number) =>
    pts.map((p) => Array.from({ length: terms }, (_, i) => ((p.w1 * (1 - p.w1)) / p.T) * (2 * p.w1 - 1) ** i));
  const names = (terms: number) => Array.from({ length: terms }, (_, i): [string, string] => [`J${i}`, 'K']);
  const nCompositions = mixed.length;
  const pureN = s1.x.length + s2.x.length;
  const fitTerms = (prefix: string, pts: Point[], off: number[], pureCalc: (s: SeriesResult) => number[]): MixtureFit[] => {
    const pureSum = [s1, s2].reduce((sum, s) => {
      const c = pureCalc(s);
      return sum + s.x.reduce((q, v, i) => q + (100 * Math.abs(v - c[i])) / v, 0);
    }, 0);
    return [1, 2, 3].map((terms) => {
      const outcome: FitOutcome =
        nCompositions < terms
          ? { ok: false, reason: `needs at least ${terms} mixture compositions` }
          : logLinearFit(names(terms), design(pts, terms), pts.map((p) => p.x), off, objective);
      return {
        id: `${prefix}${terms}`, label: `${terms} term${terms > 1 ? 's' : ''}`, terms, outcome,
        radAll: outcome.ok ? (outcome.fit.stats.rad * pts.length + pureSum) / (pts.length + pureN) : NaN,
      };
    });
  };

  const v1 = s1.fits.vanthoff;
  const v2 = s2.fits.vanthoff;
  let pure: MixtureResult['pure'] = null;
  let javh: MixtureFit[] = [];
  if (v1.ok && v2.ok) {
    const [A1, B1] = v1.fit.params.map((p) => p.value);
    const [A2, B2] = v2.fit.params.map((p) => p.value);
    pure = { A1, B1, A2, B2 };
    javh = fitTerms('javh', all, all.map((p) => p.w1 * (A1 + B1 / p.T) + (1 - p.w1) * (A2 + B2 / p.T)), (s) => (s.fits.vanthoff as { fit: ModelFit }).fit.calc);
  }
  const ja = points.length ? fitTerms('ja', points, offset, (s) => s.T.map((T) => Math.exp(lnPure(s, T)))) : [];
  const reference = ja.length ? ja : javh;
  const scored = reference.filter((f) => f.outcome.ok && Number.isFinite(f.outcome.fit.aicc));
  const score = (f: MixtureFit) => (f.outcome as { fit: ModelFit }).fit.aicc;
  const best = Math.min(...scored.map(score));
  const suggestedTerms = scored.find((f) => score(f) <= best + 2)?.terms ?? 0;
  const calc = offset.map(Math.exp);
  return {
    points, skipped: all.length - points.length,
    baseline: points.length ? { calc, stats: fitStats(points.map((p) => p.x), calc) } : null,
    ja, javh, pure, suggestedTerms,
    problem: points.length ? null : 'No mixture was measured at the same temperatures as both pure solvents, so only the van’t Hoff form was fitted.',
  };
}

/** Calculated solubility of a series model at any temperature. */
export function predictSeries(id: SeriesModelId, fit: ModelFit, T: number, Tm: number | null): number {
  const v = fit.params.map((p) => p.value);
  if (id === 'vanthoff') return Math.exp(v[0] + v[1] / T);
  if (id === 'apelblat') return Math.exp(v[0] + v[1] / T + v[2] * Math.log(T));
  return Tm === null || T > Tm ? NaN : lambdaHValue(v[0], v[1], T, Tm);
}

export function predictMixture(pure: NonNullable<MixtureResult['pure']>, J: number[], w1: number, T: number): number {
  const w2 = 1 - w1;
  const excess = J.reduce((s, j, i) => s + j * (w1 - w2) ** i, 0);
  return Math.exp(w1 * (pure.A1 + pure.B1 / T) + w2 * (pure.A2 + pure.B2 / T) + (w1 * w2 * excess) / T);
}
