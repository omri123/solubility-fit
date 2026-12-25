/** Least squares by Householder QR (Golub & Van Loan, Matrix Computations, ch. 5). */
export interface LinearSolution {
  beta: number[];
  /** Unscaled covariance (XᵀX)⁻¹. Multiply by s² for the covariance of beta. */
  xtxInv: number[][];
  residuals: number[];
  rss: number;
}

/** Returns null when X is rank deficient. X is n × p, row major. */
export function leastSquares(X: number[][], y: number[]): LinearSolution | null {
  const n = X.length;
  const p = n ? X[0].length : 0;
  if (n < p || p === 0) return null;
  // Scale the columns so that badly scaled problems stay well conditioned.
  const scale = Array.from({ length: p }, (_, j) => Math.hypot(...X.map((r) => r[j])) || 1);
  const A = X.map((r) => r.map((v, j) => v / scale[j]));
  const b = y.slice();
  for (let k = 0; k < p; k++) {
    let norm = 0;
    for (let i = k; i < n; i++) norm = Math.hypot(norm, A[i][k]);
    if (norm < 1e-13) return null;
    const alpha = A[k][k] > 0 ? -norm : norm;
    const v = new Array<number>(n).fill(0);
    for (let i = k; i < n; i++) v[i] = A[i][k];
    v[k] -= alpha;
    let vv = 0;
    for (let i = k; i < n; i++) vv += v[i] * v[i];
    const reflect = (get: (i: number) => number, set: (i: number, x: number) => void) => {
      let s = 0;
      for (let i = k; i < n; i++) s += v[i] * get(i);
      s = (2 * s) / vv;
      for (let i = k; i < n; i++) set(i, get(i) - s * v[i]);
    };
    if (vv > 0) {
      for (let j = k; j < p; j++) reflect((i) => A[i][j], (i, x) => (A[i][j] = x));
      reflect((i) => b[i], (i, x) => (b[i] = x));
    }
  }
  const backSolve = (rhs: number[]) => {
    const x = new Array<number>(p).fill(0);
    for (let i = p - 1; i >= 0; i--) {
      let s = rhs[i];
      for (let j = i + 1; j < p; j++) s -= A[i][j] * x[j];
      x[i] = s / A[i][i];
    }
    return x;
  };
  const beta = backSolve(b).map((v, j) => v / scale[j]);
  const rInv: number[][] = []; // rInv[c] is column c of R⁻¹
  for (let c = 0; c < p; c++) rInv.push(backSolve(Array.from({ length: p }, (_, i) => (i === c ? 1 : 0))));
  const xtxInv = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => {
      let s = 0;
      for (let c = 0; c < p; c++) s += rInv[c][i] * rInv[c][j];
      return s / (scale[i] * scale[j]);
    }),
  );
  const residuals = X.map((r, i) => y[i] - r.reduce((s, v, j) => s + v * beta[j], 0));
  return { beta, xtxInv, residuals, rss: residuals.reduce((s, r) => s + r * r, 0) };
}

export interface NonlinearSolution {
  params: number[];
  jacobian: number[][];
  residuals: number[];
  rss: number;
  converged: boolean;
}

/** Central-difference Jacobian of f. */
export function jacobianOf(f: (p: number[]) => number[], params: number[]): number[][] {
  const cols = params.map((pj, j) => {
    const h = Math.cbrt(2.2e-16) * Math.max(Math.abs(pj), 1e-7);
    const up = params.slice();
    const dn = params.slice();
    up[j] = pj + h;
    dn[j] = pj - h;
    const fu = f(up);
    const fd = f(dn);
    return fu.map((v, i) => (v - fd[i]) / (up[j] - dn[j]));
  });
  return cols[0].map((_, i) => cols.map((c) => c[i]));
}

/**
 * Levenberg-Marquardt with column scaling (Marquardt 1963; Moré 1978).
 * `model` returns the calculated values, and Σ(y − model)² is minimised.
 */
export function levenbergMarquardt(
  model: (p: number[]) => number[],
  y: number[],
  start: number[],
  maxIter = 500,
): NonlinearSolution | null {
  const residual = (p: number[]) => {
    const f = model(p);
    return y.map((v, i) => v - f[i]);
  };
  const sumSq = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let p = start.slice();
  let r = residual(p);
  let rss = sumSq(r);
  if (!Number.isFinite(rss)) return null;
  let lambda = 1e-3;
  let converged = false;
  const dMax = new Array<number>(p.length).fill(0);
  for (let iter = 0; iter < maxIter && !converged; iter++) {
    const J = jacobianOf(model, p);
    if (!J.every((row) => row.every(Number.isFinite))) return null;
    for (let j = 0; j < p.length; j++) dMax[j] = Math.max(dMax[j], Math.hypot(...J.map((row) => row[j])), 1e-300);
    let accepted = false;
    for (let tries = 0; tries < 60; tries++) {
      // The damped step is a least-squares problem with extra rows √λ·D.
      const rows = J.concat(p.map((_, j) => p.map((_, k) => (j === k ? Math.sqrt(lambda) * dMax[j] : 0))));
      const sol = leastSquares(rows, r.concat(p.map(() => 0)));
      if (sol) {
        const next = p.map((v, j) => v + sol.beta[j]);
        const rNext = residual(next);
        const rssNext = sumSq(rNext);
        const small = sol.beta.every((d, j) => Math.abs(d) <= 1e-11 * (Math.abs(p[j]) + 1e-11));
        if (Number.isFinite(rssNext) && rssNext <= rss) {
          p = next;
          r = rNext;
          rss = rssNext;
          lambda = Math.max(lambda / 10, 1e-15);
          accepted = true;
          converged = small || rss === 0;
          break;
        }
        if (small) {
          converged = true;
          break;
        }
      }
      lambda *= 10;
    }
    if (!accepted) {
      converged = true; // no descent direction is left at working precision
    }
  }
  return { params: p, jacobian: jacobianOf(model, p), residuals: r, rss, converged };
}
