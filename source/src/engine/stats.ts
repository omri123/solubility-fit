/** Distribution functions built on the regularised incomplete beta function (continued fraction, modified Lentz method). */
function lnGamma(z: number): number {
  // Lanczos approximation, g = 7, n = 9
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  const x = z - 1;
  let a = c[0];
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export function incompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(b, a, 1 - x);
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let f = d;
  for (let m = 1; m <= 500; m++) {
    for (const num of [
      (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)),
      (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)),
    ]) {
      d = 1 + num * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + num / c;
      if (Math.abs(c) < tiny) c = tiny;
      f *= c * d;
    }
    if (Math.abs(c * d - 1) < 1e-15) break;
  }
  return front * f;
}

/** Two-sided critical value of Student's t: P(|t| > result) = alpha. */
export function tCritical(df: number, alpha = 0.05): number {
  if (!(df > 0)) return NaN;
  const tail = (t: number) => incompleteBeta(df / 2, 0.5, df / (df + t * t));
  let lo = 0;
  let hi = 1;
  while (tail(hi) > alpha) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-13 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (tail(mid) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Upper tail of the F distribution. */
export function fTail(F: number, d1: number, d2: number): number {
  if (!(F > 0)) return 1;
  return incompleteBeta(d2 / 2, d1 / 2, d2 / (d2 + d1 * F));
}

/**
 * AICc for least squares (Hurvich & Tsai 1989). `k` counts the fitted
 * coefficients plus one for the error variance. NaN when there are too few points.
 */
export function aicc(rss: number, n: number, k: number): number {
  if (n - k - 1 <= 0) return NaN;
  const variance = Math.max(rss / n, 1e-24); // floor: a perfect fit would give −∞
  return n * Math.log(variance) + 2 * k + (2 * k * (k + 1)) / (n - k - 1);
}

export interface FitStats {
  n: number;
  /** Mean of |x − x_calc| / x, in percent. Also called MRD or ARD. */
  rad: number;
  rmsd: number;
  rmsdLn: number;
  /** R² of ln x. */
  r2: number;
}

export function fitStats(x: number[], calc: number[]): FitStats {
  const n = x.length;
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / n;
  const ln = x.map(Math.log);
  const m = mean(ln);
  const ssRes = ln.reduce((s, v, i) => s + (v - Math.log(calc[i])) ** 2, 0);
  const ssTot = ln.reduce((s, v) => s + (v - m) ** 2, 0);
  return {
    n,
    rad: 100 * mean(x.map((v, i) => Math.abs(v - calc[i]) / v)),
    rmsd: Math.sqrt(mean(x.map((v, i) => (v - calc[i]) ** 2))),
    rmsdLn: Math.sqrt(ssRes / n),
    r2: ssTot > 0 ? 1 - ssRes / ssTot : NaN,
  };
}
