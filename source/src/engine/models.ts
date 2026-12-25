import { jacobianOf, leastSquares, levenbergMarquardt } from './linalg';
import { aicc, fitStats, fTail, tCritical, type FitStats } from './stats';

/** Molar gas constant, J/(mol K) (CODATA 2018, exact). */
export const R = 8.314462618;

export type Objective = 'ln' | 'x';
export type SeriesModelId = 'vanthoff' | 'apelblat' | 'lambdah';

export interface Parameter {
  name: string;
  unit: string;
  value: number;
  se: number;
  ci: [number, number];
}

export interface ModelFit {
  params: Parameter[];
  calc: number[];
  stats: FitStats;
  /** Residual sum of squares in the space of the objective. */
  rss: number;
  /** Degrees of freedom left, n − p. */
  df: number;
  /** AICc of this fit on its own; NaN when there are too few points. */
  aicc: number;
  /** Leave-one-out RAD in percent; NaN when it cannot be computed. */
  looRad: number;
  warnings: string[];
}

export type FitOutcome = { ok: true; fit: ModelFit } | { ok: false; reason: string };

export const distinct = (v: number[]) => new Set(v.map((x) => x.toFixed(3))).size;
/** Leave-one-out refits of an iterative model take n fits, so they stop here to keep the page responsive. */
const LOO_LIMIT = 120;

function buildParams(names: [string, string][], values: number[], cov: number[][], s2: number, df: number): Parameter[] {
  const t = tCritical(df);
  return names.map(([name, unit], j) => {
    const se = df > 0 ? Math.sqrt(s2 * cov[j][j]) : NaN;
    return { name, unit, value: values[j], se, ci: [values[j] - t * se, values[j] + t * se] };
  });
}

interface RawFit {
  beta: number[];
  cov: number[][];
  calc: number[];
  rss: number;
}

/** Fits ln x = offset + X·beta, minimising the error in ln x or in x. */
export function fitLogLinear(X: number[][], x: number[], offset: number[], objective: Objective): RawFit | null {
  const p = X[0].length;
  const y = x.map((v, i) => Math.log(v) - offset[i]);
  const lin = leastSquares(X, y);
  if (!lin) return null;
  const evaluate = (b: number[]) => X.map((row, i) => Math.exp(offset[i] + row.reduce((s, v, j) => s + v * b[j], 0)));
  if (objective === 'ln') return { beta: lin.beta, cov: lin.xtxInv, calc: evaluate(lin.beta), rss: lin.rss };

  // Least squares on x. Iterate in an orthonormal basis, because A, B and C of
  // the Apelblat equation are almost perfectly correlated.
  const basis = orthonormalise(X);
  if (!basis) return null;
  const { Q, Rinv } = basis;
  const start = Array.from({ length: p }, (_, j) => Q.reduce((s, row, i) => s + row[j] * (y[i] - lin.residuals[i]), 0));
  const scale = Math.max(...x);
  const model = (g: number[]) =>
    Q.map((row, i) => Math.exp(offset[i] + row.reduce((s, v, j) => s + v * g[j], 0)) / scale);
  const sol = levenbergMarquardt(model, x.map((v) => v / scale), start);
  if (!sol) return null;
  const inner = leastSquares(sol.jacobian, sol.residuals);
  if (!inner) return null;
  const toBeta = (g: number[]) => Rinv.map((row) => row.reduce((s, v, j) => s + v * g[j], 0));
  const cov = Rinv.map((ri) =>
    Rinv.map((rj) => ri.reduce((s, a, k) => s + rj.reduce((q, b, l) => q + a * b * inner.xtxInv[k][l], 0), 0) / scale ** 2),
  );
  return { beta: toBeta(sol.params), cov, calc: model(sol.params).map((v) => v * scale), rss: sol.rss * scale ** 2 };
}

/** Modified Gram-Schmidt with reorthogonalisation: X = Q·R. Returns Q and R⁻¹. */
function orthonormalise(X: number[][]): { Q: number[][]; Rinv: number[][] } | null {
  const n = X.length;
  const p = X[0].length;
  const cols = Array.from({ length: p }, (_, j) => X.map((r) => r[j]));
  const Rm = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let j = 0; j < p; j++) {
    const original = Math.hypot(...cols[j]);
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < j; k++) {
        let d = 0;
        for (let i = 0; i < n; i++) d += cols[k][i] * cols[j][i];
        Rm[k][j] += d;
        for (let i = 0; i < n; i++) cols[j][i] -= d * cols[k][i];
      }
    }
    const norm = Math.hypot(...cols[j]);
    if (norm <= 1e-13 * original) return null;
    Rm[j][j] = norm;
    cols[j] = cols[j].map((v) => v / norm);
  }
  const Rinv = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let c = 0; c < p; c++) {
    for (let i = p - 1; i >= 0; i--) {
      let s = i === c ? 1 : 0;
      for (let j = i + 1; j < p; j++) s -= Rm[i][j] * Rinv[j][c];
      Rinv[i][c] = s / Rm[i][i];
    }
  }
  return { Q: X.map((_, i) => cols.map((c) => c[i])), Rinv };
}

function looRad(x: number[], predictWithout: (i: number) => number | null): number {
  if (x.length > LOO_LIMIT) return NaN;
  let sum = 0;
  for (let i = 0; i < x.length; i++) {
    const c = predictWithout(i);
    if (c === null || !Number.isFinite(c)) return NaN;
    sum += Math.abs(x[i] - c) / x[i];
  }
  return (100 * sum) / x.length;
}
const without = <T,>(a: T[], i: number) => a.filter((_, k) => k !== i);

/** Shared path for every model that is linear in ln x. */
export function logLinearFit(
  names: [string, string][],
  X: number[][],
  x: number[],
  offset: number[],
  objective: Objective,
): FitOutcome {
  const n = x.length;
  const p = names.length;
  if (n < p + 1) return { ok: false, reason: `needs at least ${p + 1} points, found ${n}` };
  const raw = fitLogLinear(X, x, offset, objective);
  if (!raw) return { ok: false, reason: 'the data cannot separate the parameters' };
  const df = n - p;
  let loo: number;
  if (objective === 'ln') {
    // For linear least squares the left-out residual is e / (1 − leverage), so no refit is needed.
    let sum = 0;
    X.forEach((row, i) => {
      const leverage = row.reduce((q, u, j) => q + row.reduce((w, v, k) => w + u * v * raw.cov[j][k], 0), 0);
      const y = Math.log(x[i]);
      if (leverage > 1 - 1e-9) sum = NaN; // without this point the parameters cannot be determined
      const left = (y - Math.log(raw.calc[i])) / (1 - leverage);
      sum += Math.abs(1 - Math.exp(-left));
    });
    loo = (100 * sum) / n;
  } else {
    loo = looRad(x, (i) => {
      const f = fitLogLinear(without(X, i), without(x, i), without(offset, i), objective);
      return f && Math.exp(offset[i] + X[i].reduce((s, v, j) => s + v * f.beta[j], 0));
    });
  }
  return {
    ok: true,
    fit: {
      params: buildParams(names, raw.beta, raw.cov, raw.rss / df, df),
      calc: raw.calc,
      stats: fitStats(x, raw.calc),
      rss: raw.rss,
      df,
      aicc: aicc(raw.rss, n, p + 1),
      looRad: loo,
      warnings: df === 1 ? ['Only one degree of freedom is left, so the fit is close to saturated.'] : [],
    },
  };
}

/** ln x = A + B/T */
export function fitVantHoff(T: number[], x: number[], objective: Objective): FitOutcome {
  if (distinct(T) < 3) return { ok: false, reason: 'needs at least 3 different temperatures' };
  return logLinearFit([['A', ''], ['B', 'K']], T.map((t) => [1, 1 / t]), x, T.map(() => 0), objective);
}

/** ln x = A + B/T + C ln T (Apelblat & Manzurola 1999). */
export function fitApelblat(T: number[], x: number[], objective: Objective): FitOutcome {
  if (distinct(T) < 4) return { ok: false, reason: 'needs at least 4 different temperatures' };
  // Centre 1/T and ln T for conditioning, then undo the shift in A.
  const u0 = T.reduce((s, t) => s + 1 / t, 0) / T.length;
  const v0 = T.reduce((s, t) => s + Math.log(t), 0) / T.length;
  const X = T.map((t) => [1, 1 / t - u0, Math.log(t) - v0]);
  const out = logLinearFit([['A', ''], ['B', 'K'], ['C', '']], X, x, T.map(() => 0), objective);
  if (!out.ok) return out;
  const raw = fitLogLinear(X, x, T.map(() => 0), objective)!;
  const s2 = out.fit.rss / out.fit.df;
  const g = [1, -u0, -v0];
  const [a, b, c] = raw.beta;
  const varA = g.reduce((s, gi, i) => s + g.reduce((q, gj, j) => q + gi * gj * raw.cov[i][j], 0), 0);
  const cov = raw.cov.map((r) => r.slice());
  cov[0][0] = varA;
  out.fit.params = buildParams([['A', ''], ['B', 'K'], ['C', '']], [a - b * u0 - c * v0, b, c], cov, s2, out.fit.df);
  return out;
}

/** λh equation solved for x: x = λ / (exp(λh(1/T − 1/Tm)) − 1 + λ). */
export function lambdaHValue(lambda: number, h: number, T: number, Tm: number): number {
  return lambda / (Math.expm1(lambda * h * (1 / T - 1 / Tm)) + lambda);
}

function solveLambdaH(T: number[], x: number[], Tm: number, objective: Objective, start?: number[]) {
  // Work in ln λ and ln h, so both stay positive.
  const scale = objective === 'x' ? Math.max(...x) : 1;
  const tr = (v: number) => (objective === 'ln' ? Math.log(v) : v / scale);
  const model = (q: number[]) => T.map((t) => tr(lambdaHValue(Math.exp(q[0]), Math.exp(q[1]), t, Tm)));
  const y = x.map(tr);
  let starts: number[][];
  if (start) starts = [start];
  else {
    // For a fixed λ the equation is linear in h. Scan λ and keep the best few starts.
    const scan: { q: number[]; rss: number }[] = [];
    for (let l = -12; l <= 9; l += 0.5) {
      const lam = Math.exp(l);
      let sxy = 0;
      let sxx = 0;
      T.forEach((t, i) => {
        const u = lam * (1 / t - 1 / Tm);
        sxy += u * Math.log1p((lam * (1 - x[i])) / x[i]);
        sxx += u * u;
      });
      const h = sxy / sxx;
      if (!(h > 0)) continue;
      const q = [l, Math.log(h)];
      const rss = model(q).reduce((s, v, i) => s + (v - y[i]) ** 2, 0);
      if (Number.isFinite(rss)) scan.push({ q, rss });
    }
    starts = scan.sort((a, b) => a.rss - b.rss).slice(0, 3).map((s) => s.q);
  }
  let best: ReturnType<typeof levenbergMarquardt> = null;
  for (const s of starts) {
    const sol = levenbergMarquardt(model, y, s);
    if (sol && (!best || sol.rss < best.rss)) best = sol;
  }
  return best && { q: best.params, rss: best.rss * scale ** 2, scale, converged: best.converged };
}

/** Buchowski-Ksiazczak λh equation (Buchowski, Ksiazczak & Pietrzyk 1980). */
export function fitLambdaH(T: number[], x: number[], objective: Objective, Tm: number | null): FitOutcome {
  if (Tm === null) return { ok: false, reason: 'needs the melting temperature of the solute' };
  if (distinct(T) < 3) return { ok: false, reason: 'needs at least 3 different temperatures' };
  if (T.some((t) => t >= Tm)) return { ok: false, reason: 'some temperatures are at or above the melting temperature' };
  if (x.some((v) => v >= 1)) return { ok: false, reason: 'needs mole fractions below 1' };
  const sol = solveLambdaH(T, x, Tm, objective);
  if (!sol) return { ok: false, reason: 'the fit did not converge' };
  const lambda = Math.exp(sol.q[0]);
  const h = Math.exp(sol.q[1]);
  if (!sol.converged || sol.q[0] < -12 || sol.q[0] > 12)
    return { ok: false, reason: 'the data do not pin down λ (it runs off to an extreme value)' };
  const calc = T.map((t) => lambdaHValue(lambda, h, t, Tm));
  const tr = (v: number) => (objective === 'ln' ? Math.log(v) : v);
  const J = jacobianOf((p) => T.map((t) => tr(lambdaHValue(p[0], p[1], t, Tm))), [lambda, h]);
  const inner = leastSquares(J, x.map(() => 0));
  if (!inner) return { ok: false, reason: 'the data cannot separate λ from h' };
  const n = x.length;
  const df = n - 2;
  const loo = looRad(x, (i) => {
    const s = solveLambdaH(without(T, i), without(x, i), Tm, objective, sol.q);
    return s && lambdaHValue(Math.exp(s.q[0]), Math.exp(s.q[1]), T[i], Tm);
  });
  return {
    ok: true,
    fit: {
      params: buildParams([['λ', ''], ['h', 'K']], [lambda, h], inner.xtxInv, sol.rss / df, df),
      calc,
      stats: fitStats(x, calc),
      rss: sol.rss,
      df,
      aicc: aicc(sol.rss, n, 3),
      looRad: loo,
      warnings: df === 1 ? ['Only one degree of freedom is left, so the fit is close to saturated.'] : [],
    },
  };
}

/** Partial F-test: is the C ln T term justified over van't Hoff? */
export function apelblatVsVantHoff(vh: ModelFit, ap: ModelFit): number {
  if (ap.rss <= 0 || ap.df <= 0) return NaN;
  return fTail((vh.rss - ap.rss) / (ap.rss / ap.df), 1, ap.df);
}

export interface Thermo {
  Thm: number;
  dH: number;
  dHse: number;
  dG: number;
  dGse: number;
  dS: number;
  dSse: number;
  zetaH: number;
  zetaTS: number;
}

/** Apparent functions from ln x against 1/T − 1/Thm (Krug, Hunter & Grieger 1976). Energies in kJ/mol, entropy in J/(mol K). */
export function thermodynamics(T: number[], x: number[]): Thermo | null {
  if (distinct(T) < 3) return null;
  const Thm = T.length / T.reduce((s, t) => s + 1 / t, 0);
  const sol = leastSquares(T.map((t) => [1, 1 / t - 1 / Thm]), x.map(Math.log));
  if (!sol) return null;
  const s2 = sol.rss / (T.length - 2);
  const [a, b] = sol.beta;
  const dH = (-R * b) / 1000;
  const dG = (-R * Thm * a) / 1000;
  const TdS = dH - dG;
  const dHse = (R * Math.sqrt(s2 * sol.xtxInv[1][1])) / 1000;
  const dGse = (R * Thm * Math.sqrt(s2 * sol.xtxInv[0][0])) / 1000;
  const total = Math.abs(dH) + Math.abs(TdS);
  return {
    Thm, dH, dHse, dG, dGse,
    dS: (1000 * TdS) / Thm,
    dSse: (1000 * Math.hypot(dHse, dGse)) / Thm, // slope and intercept are uncorrelated at Thm
    zetaH: (100 * Math.abs(dH)) / total,
    zetaTS: (100 * Math.abs(TdS)) / total,
  };
}
