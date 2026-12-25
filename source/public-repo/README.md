# Solubility Fit

A free web page that fits the standard correlation models to measured solubility data.

**Open it: https://omri123.github.io/solubility-fit/**

Paste a table of solubility against temperature, for single solvents or for mixtures of two solvents. You get:

- **Models for each solvent:** van't Hoff, modified Apelblat and Buchowski λh.
- **Models for mixtures:** log-linear mixing, Jouyban-Acree and Jouyban-Acree-van't Hoff.
- **Statistics:** standard errors, RAD, RMSD, R², AICc, leave-one-out error, and a test of whether the Apelblat term is justified.
- **Apparent thermodynamic functions:** ΔH, ΔG and ΔS at the harmonic mean temperature.
- **Output for a paper:** tables for Word, Excel and LaTeX, figures as PNG and SVG, a printable report and a methods paragraph.

Tables copied from a paper work as they are, including numbers such as `1.35 × 10−2`.

## Privacy
Your data never leaves the browser; we count page views only. The count is one image request to GoatCounter, without cookies. A content security policy blocks requests to any other site.

## How it was checked
The fits agree with independent scipy fits, with NIST certified regression problems, and with the values printed in three open-access papers, apart from the exceptions listed in [`source/docs/VALIDATION.md`](source/docs/VALIDATION.md). No domain expert has reviewed the tool yet, and corrections are welcome.

The methods and their citations are in [`source/docs/METHODS.md`](source/docs/METHODS.md), and also in the app.

## Limitations
- The tool describes the data you enter. It cannot detect a wrong measurement or a change of crystal form.
- With five temperatures per solvent, a three-parameter fit is close to saturated. A small error then says little about the model.
- The suggested model is a statistical summary, not proof of a mechanism.
- There are no activity-coefficient models (Wilson, NRTL, UNIQUAC), and `.xlsx` files cannot be opened directly. Pasting cells works.

## Feedback
- [Feedback form](https://tally.so/r/zEe4Lg?tool=solubility-fit&version=1.0.0)
- [Report a bug](https://github.com/omri123/solubility-fit/issues)

## Build from source
```
cd source
npm ci
npm test
npm run build
```
The page is written to `source/dist` and works from any static host. Node 22 or later is needed.

## Licence
MIT. Example data: CC BY, see `THIRD-PARTY.txt`.
