import { expect, test } from 'vitest';
import { massRatioToMoleFraction, parseNumber, parseTable, type ParseOptions } from '../../src/engine/parse';

const base: ParseOptions = { mode: 'pure', layout: 'auto', temperature: 'auto', scale: 1, unit: 'x' };
const parse = (text: string, o: Partial<ParseOptions> = {}) => parseTable(text, { ...base, ...o });

test('numbers as printed in papers', () => {
  const good: [string, number][] = [
    ['0.0123', 0.0123], ['1.35 × 10−2', 0.0135], ['1.35x10^-2', 0.0135], ['1.35·10⁻²', 0.0135], ['1.35E-2', 0.0135], ['.5', 0.5],
    ['8.71 (± 0.41) × 10− 2', 0.0871], ['0.0123 ± 0.0004', 0.0123], ['0.0123(±0.0004)', 0.0123], ['−3.2', -3.2], ['0.012*', 0.012], ['1.35 × 10^(-2)', 0.0135],
  ];
  for (const [s, v] of good) expect(parseNumber(s), s).toBe(v);
  expect(parseNumber('1,35', true)).toBe(1.35);
  for (const s of ['abc', '', '1.2.3', '12 abc', '1,234,567', 'NaN', 'Infinity', '0.0123(4)']) expect(parseNumber(s, true), s).toBeNaN();
});

const xs = (r: ReturnType<typeof parse>) => r.points.map((p) => [p.series, p.T, p.x]);
test('three layouts give the same points', () => {
  const wide = parse('T/K,Ethanol,Acetone\n298.15,0.01,0.02\n303.15,0.03,0.04');
  const rows = parse('Solvent,298.15,303.15\nEthanol,0.01,0.03\nAcetone,0.02,0.04');
  const long = parse('Solvent,T,x\nEthanol,298.15,0.01\n,303.15,0.03\nAcetone,298.15,0.02\nAcetone,303.15,0.04');
  expect([wide.layout, rows.layout, long.layout]).toEqual(['wide', 'transposed', 'long']);
  const sort = (r: ReturnType<typeof parse>) => xs(r).map(String).sort();
  expect(wide.errors.concat(rows.errors, long.errors)).toEqual([]);
  expect(sort(rows)).toEqual(sort(wide));
  expect(sort(long)).toEqual(sort(wide));
});

test('separators, decimal commas, no header, BOM, blank and comment lines', () => {
  for (const t of ['298,15;0,01\n303,15;0,03', '298,15\t0,01\n303,15\t0,03', '\uFEFF298.15 0.01\n\n# note\n303.15 0.03\r\n', '| 298.15 | 0.01 |\n| 303.15 | 0.03 |', '298.15   0.01\n303.15   0.03'])
    expect(xs(parse(t)), JSON.stringify(t)).toEqual([['Series 1', 298.15, 0.01], ['Series 1', 303.15, 0.03]]);
});

test('Celsius, scale and percentages', () => {
  const c = parse('T/°C,A\n25,1.2\n30,1.5', { scale: 1e-3 });
  expect(xs(c)).toEqual([['A', 298.15, 0.0012], ['A', 303.15, 0.0015]]);
  const guessed = parse('T,A\n25,0.12\n30,0.15');
  expect(guessed.points[0].T).toBe(298.15);
  expect(guessed.warnings.join()).toContain('°C');
  const pct = parse('w1,298.15 K,303.15 K\n0,0.01,0.02\n50,0.03,0.04\n100,0.05,0.06', { mode: 'mixture' });
  expect(pct.points.map((p) => p.w1)).toEqual([0, 0, 0.5, 0.5, 1, 1]);
});

test('mixture layouts', () => {
  const a = parse('w1,298.15,303.15\n0,0.01,0.02\n0.5,0.03,0.04', { mode: 'mixture' });
  const b = parse('T/K,0,0.5\n298.15,0.01,0.03\n303.15,0.02,0.04', { mode: 'mixture' });
  const c = parse('0,298.15,0.01\n0,303.15,0.02\n0.5,298.15,0.03\n0.5,303.15,0.04', { mode: 'mixture' });
  const key = (r: typeof a) => r.points.map((p) => `${p.w1} ${p.T} ${p.x}`).sort();
  expect(a.errors.concat(b.errors, c.errors)).toEqual([]);
  expect(a.points).toHaveLength(4);
  expect(key(b)).toEqual(key(a));
  expect(key(c)).toEqual(key(a));
});

test('bad tables give an error and no points', () => {
  const bad: [string, RegExp][] = [
    ['', /empty/], ['abc', /one column/], ['T,A', /no data/], ['T/K,A\n298.15,-0.1', /above zero/], ['T/K,A\n298.15,3.2', /below 1/],
    ['T/K,A\n25,0.1\n298.15,0.2', /below 200/], ['T/K,A\nx,0.1', /not a temperature/], ['T/K,A\n298.15,', /No solubility/],
  ];
  for (const [t, re] of bad) {
    const r = parse(t);
    expect(r.points, t).toEqual([]);
    expect(r.errors.join(' '), t).toMatch(re);
  }
  expect(parse('w1,298.15\nfoo,0.1', { mode: 'mixture' }).errors.join()).toMatch(/not a fraction/);
  expect(parse(`T/K,A\n${Array.from({ length: 6000 }, (_, i) => `${280 + i / 100},0.1`).join('\n')}`).errors.join()).toMatch(/limit/);
});

test('empty cells are skipped with a warning', () => {
  const r = parse('T/K,A,B\n298.15,0.1,\n303.15,n/a,0.2');
  expect(r.points).toHaveLength(2);
  expect(r.warnings.join()).toContain('2 empty cells');
});

test('g per 100 g solvent to mole fraction', () => {
  // 10 g of a 100 g/mol solute (0.1 mol) in 100 g of water (5.551 mol)
  expect(massRatioToMoleFraction(10, 100, [[1, 18.015]])).toBeCloseTo(0.1 / (0.1 + 100 / 18.015), 12);
  // 50:50 by mass of ethanol and water
  expect(massRatioToMoleFraction(10, 100, [[0.5, 46.069], [0.5, 18.015]])).toBeCloseTo(0.1 / (0.1 + 50 / 46.069 + 50 / 18.015), 12);
});

test('hints when the wrong kind of measurement is chosen, or a heading repeats', () => {
  const mix = 'w1,298.15,303.15\n0,0.01,0.02\n0.5,0.03,0.04\n1,0.05,0.06';
  expect(parse(mix).warnings.join()).toContain('Mixtures of two solvents');
  expect(parse('T/K,Ethanol\n298.15,0.1', { mode: 'mixture' }).errors.join()).toContain('Single solvents');
  expect(parse('T/K,Ethanol,Ethanol\n298.15,0.1,0.11').warnings.join()).toContain('repeat measurements');
});
