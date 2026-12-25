import { useMemo, useState } from 'preact/hooks';
import methods from '../../docs/METHODS.md?raw';
import { analyze, MODEL_IDS, MODEL_NAMES, predictSeries, type Analysis, type Point } from '../engine/analyze';
import type { Objective, SeriesModelId } from '../engine/models';
import { massRatioToMoleFraction, parseNumber, parseTable, SOLVENT_MASS, type ParseOptions, type Unit } from '../engine/parse';
import { Chart, download, type ChartSeries } from './Chart';
import { fixed, sig } from './format';
import { Markdown } from './markdown';
import { SAMPLES } from './samples';
import { methodsText, summarize } from './summary';
import { comparisonTable, dataTable, mixtureTables, parameterTables, thermoTable, toCsv, toHtml, toLatex, toTsv, type Table } from './tables';

export const VERSION = __APP_VERSION__;
const FEEDBACK = `https://tally.so/r/zEe4Lg?tool=solubility-fit&version=${VERSION}`;
const ISSUES = 'https://github.com/omri123/solubility-fit/issues';

const HUES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
/** Ordered colours, light to dark blue, for compositions and temperatures. */
const RAMP = ['#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
const ramp = (i: number, n: number) => RAMP[n < 2 ? 5 : Math.round((i * (RAMP.length - 1)) / (n - 1))];
const MAX_SHOWN = 8;

const SCALES: [string, number][] = [['as they are', 1], ['× 10² (enter 1.23 for 0.0123)', 1e-2], ['× 10³ (enter 1.23 for 0.00123)', 1e-3], ['× 10⁴', 1e-4], ['× 10⁵', 1e-5], ['× 10⁶', 1e-6]];

interface Form {
  text: string;
  mode: 'pure' | 'mixture';
  layout: ParseOptions['layout'];
  temperature: ParseOptions['temperature'];
  scale: number;
  unit: Unit;
  Tm: string;
  objective: Objective;
  soluteM: string;
  masses: Record<string, string>;
}
const EMPTY: Form = { text: '', mode: 'pure', layout: 'auto', temperature: 'auto', scale: 1, unit: 'x', Tm: '', objective: 'ln', soluteM: '', masses: {} };

interface Outcome { analysis: Analysis | null; errors: string[]; warnings: string[]; solvents: string[] }

export function run(f: Form): Outcome {
  if (!f.text.trim()) return { analysis: null, errors: [], warnings: [], solvents: [] };
  const parsed = parseTable(f.text, f);
  const errors = parsed.errors.slice();
  const warnings = parsed.warnings.slice();
  const solvents = f.mode === 'mixture' ? ['Solvent 1', 'Solvent 2'] : [...new Set(parsed.points.map((p) => p.series))];
  let Tm: number | null = null;
  if (f.Tm.trim()) {
    const v = parseNumber(f.Tm, true);
    if (!(v > 0)) errors.push(`The melting temperature “${f.Tm}” is not a positive number.`);
    else {
      Tm = v;
      const hottest = Math.max(...parsed.points.map((p) => p.T));
      if (v <= hottest) warnings.push(`The melting temperature (${v} K) is not above every measured temperature, so the λh model is skipped where it is not. Enter it in K, not °C.`);
    }
  }
  let points: Point[] = parsed.points;
  if (f.unit === 'g100g' && points.length) {
    const M = parseNumber(f.soluteM, true);
    const massOf = (s: string) => parseNumber(f.masses[s] ?? String(SOLVENT_MASS[s.toLowerCase()] ?? ''), true);
    const missing = solvents.filter((s) => !(massOf(s) > 0));
    if (!(M > 0)) errors.push('Enter the molar mass of the solute to convert to mole fractions.');
    if (missing.length) errors.push(`Enter the molar mass of ${missing.join(', ')}.`);
    if (!errors.length)
      points = points.map((p) => ({
        ...p,
        x: massRatioToMoleFraction(p.x, M, f.mode === 'mixture' ? [[p.w1, massOf('Solvent 1')], [1 - p.w1, massOf('Solvent 2')]] : [[1, massOf(p.series)]]),
      }));
  }
  if (errors.length || !points.length) return { analysis: null, errors, warnings, solvents };
  return { analysis: analyze(points, { mode: f.mode, objective: f.objective, Tm, moleFraction: f.unit !== 'other' }), errors, warnings, solvents };
}

export function App() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [sample, setSample] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const out = useMemo(() => run(form), [form]);
  const loaded = SAMPLES.find((s) => s.id === sample);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError('');
    if (file.size > 2_000_000) return setFileError('The file is larger than 2 MB. Paste only the solubility table.');
    const text = await file.text();
    if (/\.(xlsx?|ods)$/i.test(file.name) || text.includes('\0')) return setFileError('Spreadsheet files cannot be read directly. Copy the cells and paste them here, or save as CSV.');
    setSample(null);
    set('text', text);
  };

  return (
    <>
      <header>
        <h1>Solubility Fit</h1>
        <p>Paste measured solubilities and get the standard correlation models, their statistics, and tables for your paper. Your data never leaves this browser.</p>
        <nav class="no-print"><a href="#methods">Methods and limitations</a><a href={FEEDBACK} target="_blank" rel="noopener noreferrer">Give feedback</a><a href={ISSUES} target="_blank" rel="noopener noreferrer">Report a bug</a></nav>
      </header>
      <main>
        <section class="panel no-print" aria-labelledby="in">
          <h2 id="in">Your data</h2>
          <fieldset class="row">
            <legend>What did you measure?</legend>
            <label><input type="radio" name="mode" checked={form.mode === 'pure'} onChange={() => set('mode', 'pure')} /> Single solvents</label>
            <label><input type="radio" name="mode" checked={form.mode === 'mixture'} onChange={() => set('mode', 'mixture')} /> Mixtures of two solvents</label>
          </fieldset>
          <div class="grid">
            <div>
              <label for="table">Solubility table</label>
              <textarea id="table" rows={13} spellcheck={false} value={form.text}
                placeholder={form.mode === 'pure' ? 'T/K\tEthanol\tAcetone\n298.15\t0.0412\t0.0140\n303.15\t0.0511\t0.0172' : 'w1\t298.15 K\t303.15 K\n0\t3.12E-6\t4.00E-6\n0.5\t2.40E-4\t2.81E-4\n1\t1.73E-2\t1.92E-2'}
                onInput={(e) => { setSample(null); set('text', e.currentTarget.value); }} />
              <div class="row">
                <label class="file">Open a CSV or text file <input type="file" accept=".csv,.tsv,.txt,.dat" onChange={(e) => { void readFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
                {form.text && <button type="button" class="small" onClick={() => { setForm(EMPTY); setSample(null); }}>Clear</button>}
              </div>
              {fileError && <p class="error" role="alert">{fileError}</p>}
              <p class="hint">
                {form.mode === 'pure'
                  ? 'Copy cells from Excel or a paper. Put temperatures in the first column and one solvent per column, or one solvent per row with temperatures on top. Three columns (solvent, T, x) work too.'
                  : 'Copy cells from Excel or a paper. Put the fraction of solvent 1 in the first column and temperatures on top, or the other way round. Three columns (w1, T, x) work too. Include both pure solvents (0 and 1).'}
              </p>
            </div>
            <div class="options">
              <label>Solubility is given as
                <select value={form.unit} onChange={(e) => set('unit', e.currentTarget.value as Unit)}>
                  <option value="x">mole fraction</option>
                  <option value="g100g">g solute per 100 g solvent</option>
                  <option value="other">another unit (fitted as it is)</option>
                </select>
              </label>
              <label>Values are given
                <select value={String(form.scale)} onChange={(e) => set('scale', Number(e.currentTarget.value))}>
                  {SCALES.map(([l, v]) => <option value={String(v)}>{l}</option>)}
                </select>
              </label>
              {form.unit === 'g100g' && (
                <fieldset>
                  <legend>Molar masses (g/mol)</legend>
                  <label>Solute <input inputMode="decimal" value={form.soluteM} onInput={(e) => set('soluteM', e.currentTarget.value)} /></label>
                  {out.solvents.map((s) => (
                    <label>{s} <input inputMode="decimal" value={form.masses[s] ?? SOLVENT_MASS[s.toLowerCase()] ?? ''} onInput={(e) => set('masses', { ...form.masses, [s]: e.currentTarget.value })} /></label>
                  ))}
                  {form.mode === 'mixture' && <p class="hint">w1 must be a mass fraction here.</p>}
                </fieldset>
              )}
              <label>Melting temperature of the solute, in K (optional)
                <input inputMode="decimal" value={form.Tm} placeholder="needed for the λh model" onInput={(e) => set('Tm', e.currentTarget.value)} />
              </label>
              <label>Minimise the error in
                <select value={form.objective} onChange={(e) => set('objective', e.currentTarget.value as Objective)}>
                  <option value="ln">ln x (relative error, usual)</option>
                  <option value="x">x (absolute error)</option>
                </select>
              </label>
              <details>
                <summary>If the table is read wrongly</summary>
                <label>Table layout
                  <select value={form.layout} onChange={(e) => set('layout', e.currentTarget.value as Form['layout'])}>
                    <option value="auto">detect</option>
                    <option value="wide">temperatures in the first column</option>
                    <option value="transposed">temperatures in the first row</option>
                    <option value="long">three columns: solvent or w1, T, x</option>
                  </select>
                </label>
                <label>Temperature unit
                  <select value={form.temperature} onChange={(e) => set('temperature', e.currentTarget.value as Form['temperature'])}>
                    <option value="auto">detect</option><option value="K">K</option><option value="C">°C</option>
                  </select>
                </label>
              </details>
            </div>
          </div>
          <div class="row samples">
            <span>Try an example:</span>
            {SAMPLES.map((s) => (
              <button type="button" class="small" onClick={() => { setSample(s.id); setFileError(''); setForm({ ...EMPTY, text: s.text, mode: s.mode, Tm: s.Tm }); }}>{s.label}</button>
            ))}
          </div>
          {loaded && <p class="hint">Example data from <a href={loaded.url} target="_blank" rel="noopener noreferrer">{loaded.source}</a>.</p>}
        </section>

        {(out.errors.length > 0 || out.warnings.length > 0) && (
          <section class="panel" aria-live="polite">
            {out.errors.length > 0 && <div class="error" role="alert"><strong>The table could not be used.</strong><ul>{out.errors.map((e) => <li>{e}</li>)}</ul></div>}
            {out.warnings.length > 0 && <ul class="warn">{out.warnings.map((e) => <li>{e}</li>)}</ul>}
          </section>
        )}
        {out.analysis && <Results a={out.analysis} unit={form.unit} />}

        <section class="panel" id="methods">
          <h2>Methods and limitations</h2>
          <Markdown text={methods} />
        </section>
      </main>
      <footer>
        <p><strong>Privacy.</strong> Your data never leaves the browser; we count page views only. The count is one image request to <a href="https://www.goatcounter.com/help/privacy" target="_blank" rel="noopener noreferrer">GoatCounter</a>, without cookies. Like any web server, it sees your IP address and browser type.</p>
        <p>Free and open source (MIT). Version {VERSION}. <a href="https://github.com/omri123/solubility-fit" target="_blank" rel="noopener noreferrer">Source code</a> · <a href={FEEDBACK} target="_blank" rel="noopener noreferrer">Give feedback</a> · <a href={ISSUES} target="_blank" rel="noopener noreferrer">Report a bug</a></p>
      </footer>
    </>
  );
}

function Results({ a, unit }: { a: Analysis; unit: Unit }) {
  const available = MODEL_IDS.filter((id) => a.series.some((s) => s.fits[id].ok));
  const [picked, setPicked] = useState<SeriesModelId | null>(null);
  const [logPick, setLog] = useState<boolean | null>(null);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const model = picked && available.includes(picked) ? picked : (a.ranking.suggested ?? available[0]);
  const mixture = a.options.mode === 'mixture';
  const first = mixture ? 'w1' : 'Solvent';
  const summary = useMemo(() => summarize(a), [a]);
  const tables = useMemo(() => {
    const list: Table[] = [];
    if (a.ranking.models.length > 1) list.push(comparisonTable(a));
    list.push(...mixtureTables(a), ...parameterTables(a, first));
    const th = thermoTable(a, first);
    return th ? [...list, th, dataTable(a, first)] : [...list, dataTable(a, first)];
  }, [a]);

  const all = a.series.flatMap((s) => s.x);
  const log = logPick ?? Math.max(...all) / Math.min(...all) > 30;
  const quantity = unit === 'other' ? 'Solubility' : 'Mole-fraction solubility, x';

  // Beyond eight solvents colour and shape no longer tell the series apart, so only a selection is drawn.
  const tooMany = !mixture && a.series.length > MAX_SHOWN;
  const isShown = (name: string, i: number) => hidden[name] === undefined ? !tooMany || i < MAX_SHOWN : !hidden[name];
  const shownCount = a.series.filter((s, i) => isShown(s.name, i)).length;
  const base = a.series.map((s, i) => ({ s, i, color: mixture ? ramp(i, a.series.length) : HUES[i % HUES.length], marker: i })).filter(({ s, i }) => isShown(s.name, i));
  const curve = (s: Analysis['series'][number], tx: (T: number) => number, ty: (x: number) => number): [number, number][] => {
    const f = model && s.fits[model];
    if (!f || !f.ok) return [];
    const lo = s.T[0];
    const hi = s.T[s.T.length - 1];
    return Array.from({ length: 61 }, (_, k) => lo + ((hi - lo) * k) / 60).map((T) => [tx(T), ty(predictSeries(model, f.fit, T, a.options.Tm))]);
  };
  const note = (T: number, x: number) => `${sig(x, 3)} at ${fixed(T, 2)} K`;
  const make = (tx: (T: number) => number, ty: (x: number) => number): ChartSeries[] =>
    base.map(({ s, color, marker }) => ({ name: s.name, color, marker, points: s.T.map((T, i) => ({ x: tx(T), y: ty(s.x[i]), note: note(T, s.x[i]) })), line: curve(s, tx, ty) }));
  const deviations: ChartSeries[] = base.flatMap(({ s, color, marker }) => {
    const f = model && s.fits[model];
    if (!f || !f.ok) return [];
    const rd = s.T.map((_, i) => (100 * (s.x[i] - f.fit.calc[i])) / s.x[i]);
    return [{ name: s.name, color, marker, line: [], points: s.T.map((T, i) => ({ x: T, y: rd[i], note: `${fixed(rd[i], 2)}% at ${fixed(T, 2)} K` })) }];
  });

  const m = a.mixture;
  const bestJa = m?.ja.find((f) => f.terms === m.suggestedTerms) ?? m?.ja.find((f) => f.outcome.ok);
  const compositionChart = m && bestJa?.outcome.ok ? (() => {
    const J = bestJa.outcome.fit.params.map((p) => p.value);
    const temps = [...new Set(m.points.map((p) => p.T))].sort((p, q) => p - q);
    const pureAt = (w: number, T: number) => {
      const s = a.series.find((q) => q.w1 === w)!;
      const v = s.x.filter((_, i) => Math.abs(s.T[i] - T) <= 0.11);
      return v.reduce((q, x) => q + Math.log(x), 0) / v.length;
    };
    return temps.map((T, i): ChartSeries => {
      const [l1, l0] = [pureAt(1, T), pureAt(0, T)];
      const value = (w: number) => Math.exp(w * l1 + (1 - w) * l0 + ((w * (1 - w)) / T) * J.reduce((q, j, k) => q + j * (2 * w - 1) ** k, 0));
      return {
        name: `${fixed(T, 2)} K`, color: ramp(i, temps.length), marker: i,
        points: a.series.flatMap((s) => s.x.flatMap((x, k) => (s.T[k] === T ? [{ x: s.w1, y: x, note: `${sig(x, 3)} at w1 = ${s.w1}` }] : []))),
        line: Array.from({ length: 81 }, (_, k) => [k / 80, value(k / 80)] as [number, number]),
      };
    });
  })() : null;

  return (
    <>
      <section class="panel" aria-labelledby="res" id="results">
        <h2 id="res">{summary.headline}</h2>
        <ul>{summary.points.map((p) => <li>{p}</li>)}</ul>
        {summary.cautions.length > 0 && <><h3>Before you rely on this</h3><ul class="warn">{summary.cautions.map((p) => <li>{p}</li>)}</ul></>}
        <p class="hint">This is a statistical suggestion for the data you entered. Look at the plots below, and see the <a href="#methods">limitations</a>.</p>
        <div class="row no-print">
          <button type="button" onClick={() => download('solubility-fit.csv', '\uFEFF' + tables.map((t) => [t.title, toCsv(t), ...t.notes.map((n) => `"${n.replace(/"/g, '""')}"`)].join('\r\n')).join('\r\n\r\n'), 'text/csv')}>Download all tables (CSV)</button>
          <button type="button" onClick={() => window.print()}>Print or save as PDF</button>
        </div>
      </section>

      <section class="panel" aria-labelledby="plots">
        <h2 id="plots">Evidence plots</h2>
        <div class="row no-print">
          <label>Curve
            <select value={model} onChange={(e) => setPicked(e.currentTarget.value as SeriesModelId)}>{available.map((id) => <option value={id}>{MODEL_NAMES[id]}</option>)}</select>
          </label>
          <label><input type="checkbox" checked={log} onChange={(e) => setLog(e.currentTarget.checked)} /> Logarithmic solubility axis</label>
        </div>
        {tooMany && (
          <fieldset class="row no-print">
            <legend>Series in the plots (up to {MAX_SHOWN})</legend>
            {a.series.map((s, i) => {
              const on = isShown(s.name, i);
              return <label><input type="checkbox" checked={on} disabled={!on && shownCount >= MAX_SHOWN} onChange={() => setHidden({ ...hidden, [s.name]: on })} /> {s.name}</label>;
            })}
          </fieldset>
        )}
        <div class="charts">
          {compositionChart && <Chart id="composition" title={`Solubility against composition, with the Jouyban-Acree model (${bestJa!.label})`} xLabel="Fraction of solvent 1, w1" yLabel={quantity} yLog={log} series={compositionChart} />}
          <Chart id="solubility" title={`Solubility against temperature${model ? `, with ${MODEL_NAMES[model]} curves` : ''}`} xLabel="T / K" yLabel={quantity} yLog={log} series={make((T) => T, (x) => x)} />
          <Chart id="vant-hoff" title="van’t Hoff plot. Straight lines mean the Apelblat term is not needed" xLabel="1000 K / T" yLabel={unit === 'other' ? 'ln S' : 'ln x'} series={make((T) => 1000 / T, Math.log)} />
          <Chart id="deviations" title={`Deviations${model ? ` from ${MODEL_NAMES[model]}` : ''}. A pattern instead of scatter means the model is missing something`} xLabel="T / K" yLabel="(measured − calculated) / measured, %" zeroLine series={deviations} />
        </div>
      </section>

      <section class="panel" aria-labelledby="tabs">
        <h2 id="tabs">Tables</h2>
        {tables.map((t) => <TableView t={t} key={t.id} />)}
      </section>
      <section class="panel" aria-labelledby="mt">
        <h2 id="mt">Text for your methods section</h2>
        <p id="methods-text">{methodsText(a, VERSION)}</p>
        <CopyButton label="Copy text" make={() => ({ plain: methodsText(a, VERSION) })} />
      </section>
    </>
  );
}

function CopyButton({ label, make }: { label: string; make: () => { plain: string; html?: string } }) {
  const [state, setState] = useState('');
  const copy = async () => {
    const { plain, html } = make();
    try {
      if (html && typeof ClipboardItem !== 'undefined')
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      else await navigator.clipboard.writeText(plain);
      setState('Copied');
    } catch {
      setState('Copying was blocked by the browser. Select the text instead.');
    }
    setTimeout(() => setState(''), 3000);
  };
  return <><button type="button" class="small no-print" onClick={() => void copy()}>{label}</button><span class="hint" role="status">{state}</span></>;
}

function TableView({ t }: { t: Table }) {
  const long = t.rows.length > 30;
  const grid = (
    <div class="scroll" tabIndex={0} role="region" aria-label={t.title}>
      <table id={`table-${t.id}`}>
        <thead><tr>{t.head.map((h) => <th scope="col">{h}</th>)}</tr></thead>
        <tbody>{t.rows.map((r) => <tr>{r.map((c, j) => (j ? <td>{c}</td> : <th scope="row">{c}</th>))}</tr>)}</tbody>
      </table>
    </div>
  );
  return (
    <div class="table">
      <h3>{t.title}</h3>
      <div class="row no-print">
        <CopyButton label="Copy for Word or Excel" make={() => ({ plain: toTsv(t), html: toHtml(t) })} />
        <button type="button" class="small" onClick={() => download(`${t.id}.csv`, '\uFEFF' + toCsv(t), 'text/csv')}>CSV</button>
        <button type="button" class="small" onClick={() => download(`${t.id}.tex`, toLatex(t), 'application/x-tex')}>LaTeX</button>
      </div>
      {long ? <details><summary>Show {t.rows.length} rows</summary>{grid}</details> : grid}
      {t.notes.map((n) => <p class="hint">{n}</p>)}
    </div>
  );
}
