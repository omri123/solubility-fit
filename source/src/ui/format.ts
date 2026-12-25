const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
export const superscript = (n: number) => [...String(n)].map((c) => SUP[c]).join('');

/** Fixed number of decimals with a real minus sign. */
export const fixed = (v: number, d: number) => (Number.isFinite(v) ? v.toFixed(d).replace('-', '−') : '–');

/** Significant figures; switches to a power of ten outside 0.001 to 99999. */
export function sig(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return '–';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e5) {
    const d = Math.max(0, digits - 1 - Math.floor(Math.log10(a)));
    return fixed(v, d);
  }
  const [m, e] = v.toExponential(digits - 1).split('e');
  return `${m.replace('-', '−')} × 10${superscript(Number(e))}`;
}

export const pValue = (p: number) => (!Number.isFinite(p) ? '–' : p < 0.001 ? '< 0.001' : p.toFixed(3));

/**
 * Decimals for a fitted parameter. A, B and C are strongly correlated, so rounding
 * them to their standard errors would visibly move the curve. These keep the
 * calculated solubility within about 0.1%.
 */
export function param(name: string, v: number): string {
  if (name === 'B') return fixed(v, 1);
  if (name === 'C') return fixed(v, 4);
  if (name.startsWith('J')) return fixed(v, 1);
  if (name === 'λ' || name === 'h') return sig(v, 5);
  return fixed(v, 3);
}
/** A standard error at two significant figures, with no more decimals than useful. */
export const stdErr = (v: number) => (v >= 10 && v < 1e5 ? v.toFixed(0) : sig(v, 2));

/** Unicode table text to LaTeX. */
export function latex(s: string): string {
  const sup = (t: string) => [...t].map((c) => Object.keys(SUP).find((k) => SUP[k] === c)).join('');
  return s
    .replace(/([\\&%$#_{}])/g, '\\$1')
    .replace(/ × 10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e: string) => ` $\\times 10^{${sup(e)}}$`)
    .replace(/([a-zA-Z)])([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, a: string, e: string) => `${a}$^{${sup(e)}}$`)
    .replace(/R²/g, '$R^2$').replace(/²/g, '$^2$')
    .replace(/−/g, '$-$').replace(/±/g, '$\\pm$').replace(/λ/g, '$\\lambda$').replace(/Δ/g, '$\\Delta$')
    .replace(/ζ/g, '$\\zeta$').replace(/·/g, '$\\cdot$').replace(/°/g, '$^\\circ$').replace(/–/g, '--').replace(/’/g, "'")
    .replace(/</g, '$<$').replace(/>/g, '$>$');
}
