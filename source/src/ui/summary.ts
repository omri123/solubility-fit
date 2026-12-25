import { MODEL_NAMES, type Analysis } from '../engine/analyze';
import type { SeriesModelId } from '../engine/models';
import { fixed } from './format';

const list = (s: string[]) => (s.length < 2 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`);

export interface Summary { headline: string; points: string[]; cautions: string[] }

export function summarize(a: Analysis): Summary {
  const r = a.ranking;
  const points: string[] = [];
  const cautions: string[] = [];
  const name = (id: SeriesModelId) => MODEL_NAMES[id];
  let headline = 'There are too few points to compare the models.';
  if (r.suggested) {
    const m = r.models.find((q) => q.id === r.suggested)!;
    headline = r.models.length > 1 ? `Suggested model: ${name(r.suggested)}` : `Only ${name(r.suggested)} could be fitted`;
    points.push(`Its calculated values are ${fixed(m.rad, 2)}% away from the measured ones on average (RAD), over ${r.seriesUsed} series and ${r.points} points.`);
    if (r.models.length > 1) {
      points.push(
        r.close.length
          ? `${list(r.close.map(name))} describe${r.close.length > 1 ? '' : 's'} the data about equally well by ${r.criterion}. The model with fewer parameters is suggested.`
          : `It has the lowest ${r.criterion}${r.criterion === 'AICc' ? ', which weighs the fit against the number of parameters' : ''}.`,
      );
    }
    if (r.criterion === 'leave-one-out error') cautions.push('There are too few points for AICc, so the models were compared by their leave-one-out error.');
  }
  const tested = a.series.filter((s) => Number.isFinite(s.pApelblat));
  if (tested.length) {
    const curved = tested.filter((s) => s.pApelblat < 0.05).length;
    points.push(`Curvature beyond van’t Hoff is statistically clear (p < 0.05) in ${curved} of ${tested.length} series.`);
  }
  if (a.mixture) {
    const m = a.mixture;
    if (m.problem) cautions.push(m.problem);
    const best = m.ja.find((f) => f.terms === m.suggestedTerms);
    if (best?.outcome.ok && m.baseline)
      points.push(`Mixtures: Jouyban-Acree with ${best.label} gives a RAD of ${fixed(best.outcome.fit.stats.rad, 2)}%, against ${fixed(m.baseline.stats.rad, 2)}% for log-linear mixing without any fitted term.`);
    const high = best?.outcome.ok && best.outcome.fit.stats.rad > 10;
    if (high) cautions.push('The mixture model misses the data by more than 10% on average. Check for a solubility maximum or a change of the solid phase.');
  }
  const saturated = a.series.filter((s) => s.fits.apelblat.ok && s.fits.apelblat.fit.df <= 2).length;
  if (saturated) cautions.push(`In ${saturated} of ${a.series.length} series the Apelblat fit has two or fewer degrees of freedom left. Its low RAD there is weak evidence.`);
  if (a.options.moleFraction && a.options.Tm === null) cautions.push('The λh model was skipped. Enter the melting temperature to include it.');
  const failed = a.series.filter((s) => !s.fits.vanthoff.ok);
  if (failed.length) cautions.push(`Not fitted: ${list(failed.map((s) => `${s.name} (${(s.fits.vanthoff as { reason: string }).reason})`))}.`);
  const falling = a.series.filter((s) => s.thermo && s.thermo.dH < 0);
  if (falling.length) cautions.push(`Solubility falls with temperature in ${list(falling.map((s) => s.name))}. That is unusual for organic solids, so check the data.`);
  return { headline, points, cautions };
}

/** A paragraph the user can adapt for the experimental section of a paper. */
export function methodsText(a: Analysis, version: string): string {
  const fitted = (['vanthoff', 'apelblat', 'lambdah'] as const).filter((id) => a.series.some((s) => s.fits[id].ok));
  const what = a.options.objective === 'ln' ? 'the logarithm of the solubility' : 'the solubility';
  const parts = [
    `The solubility data were correlated with the ${list(fitted.map(name2))} equation${fitted.length > 1 ? 's' : ''} by least squares on ${what}, separately for each ${a.options.mode === 'mixture' ? 'solvent composition' : 'solvent'}.`,
  ];
  if (fitted.includes('lambdah')) parts.push(`The melting temperature was set to ${a.options.Tm} K.`);
  if (a.mixture?.ja.some((f) => f.outcome.ok))
    parts.push('Solvent mixtures were described with the Jouyban-Acree model, whose J terms were obtained by regression without an intercept, using the solubilities in the pure solvents.');
  if (a.ranking.criterion !== 'none') parts.push(`Models were compared by ${a.ranking.criterion === 'AICc' ? 'the corrected Akaike information criterion (AICc)' : 'their leave-one-out error'}.`);
  parts.push('Apparent thermodynamic functions were derived at the harmonic mean temperature from ln x against 1/T − 1/Thm.');
  parts.push(`Calculations were done with Solubility Fit ${version} (https://omri123.github.io/solubility-fit/).`);
  return parts.join(' ');
}
const name2 = (id: SeriesModelId) => ({ vanthoff: 'van’t Hoff', apelblat: 'modified Apelblat', lambdah: 'Buchowski λh' })[id];
