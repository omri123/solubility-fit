# Validation

The targets were set before any fit was run. All checks are automated in `tests/unit`, except the BigSolDB run (`npm run fetch-data`, then `npm run stress`).

## 2026-12-25: version 1.0.0

| # | Check | Target | Result | |
|---|---|---|---|---|
| V1 | Linear solver, NIST StRD Longley | ≥ 7 digits | 11.4 digits (standard errors 12.7) | pass |
| V2 | Nonlinear solver, NIST StRD Misra1a and MGH09, both starts | ≥ 6 digits | 11.0 and 11.2; 8.8 and 7.7 | pass |
| V3 | 240 fits on the five sample tables, against scipy | parameters 1e-5, standard errors 1e-3 (relative) | worst 4.5e-6 and 6.3e-7 | pass |
| V4 | Published van't Hoff slopes, 37 values | within 1% | 28 within; 9 outside, all explained by rounding (below) | see below |
| V5 | Published Apelblat and λh fits, 31 values | our RAD ≤ theirs + 0.1 points | all | pass |
| V6 | Published Jouyban-Acree J terms, 6 sets | J within 2%, MRD within 0.2 points | 2 within; 2 explained by rounding; 2 not reproducible (below) | see below |
| V7 | Published ΔH and ΔG, 45 rows | within 1% or 0.05 kJ/mol | 37 within; 8 outside, all explained by rounding | see below |
| V8 | Synthetic data, exact | 1e-6 | all models, both objectives | pass |
| V8 | Synthetic data, 1% noise, 4,000 runs: coverage of the 95% intervals | 93–97% | van't Hoff 95.3 and 95.5%, Apelblat 94.0%, λh 95.4% | pass |

An extra 200,000 simulated Apelblat fits with five other random streams covered 95.0 to 95.2%, so the 94.0% is chance.

### Published values outside the target
The papers print solubilities to three significant figures. The test computes how far that rounding alone can move a slope or a J term. **Every van't Hoff, ΔH and salicylic acid J value outside its target lies within that limit.** Examples:

| System | Quantity | Paper | This tool | Largest shift from rounding |
|---|---|---|---|---|
| Resveratrol in n-propanol | B (K) | −1503.3 | −1525.3 | 44.0 |
| Salicylic acid, w1 = 0.3 (2-propanol + ethylene glycol) | B (K) | −2143.7 | −2165.8 | 25.5 |
| Salicylic acid, w1 = 0.7 (2-propanol + propylene glycol) | B (K) | −528.0 | −541.3 | 32.5 |
| Salicylic acid (2-propanol + propylene glycol) | J2 (K) | −94.9 | −100.2 | 37.0 |

This also shows how weakly some published parameters are determined by the data.

### Jouyban-Acree
| System | J0, J1, J2 in the paper | This tool | MRD in the paper | This tool, all points | This tool, mixtures only |
|---|---|---|---|---|---|
| Salicylic acid, 2-propanol + ethylene glycol | 784.6, −326.9, −173.0 | 785.1, −326.6, −173.1 | 3.7% | 3.77% | 4.61% |
| Salicylic acid, 2-propanol + propylene glycol | 316.8, 278.0, −94.9 | 316.2, 279.0, −100.2 | 1.3% | 1.32% | 1.61% |

The published MRD averages over the pure solvents as well, which the model reproduces by construction. The tool shows both numbers.

**Not reproducible:** the resveratrol paper gives one J term, 83.2 (78.65 for the van't Hoff form). Least squares on its printed data gives 28.8. Put into the paper's own equation, J = 83.2 leaves a mean error of 3.4%, more than using no J term at all (1.9%); J = 28.8 leaves 0.9%. A different definition may have been used. A test keeps this comparison.

### Real-data robustness
BigSolDB 2.0 (CC BY 4.0, [doi:10.5281/zenodo.15094979](https://doi.org/10.5281/zenodo.15094979)) has 11,448 series with at least five temperatures.
- van't Hoff and Apelblat fitted all of them. The median RAD was 1.60% and 0.82%.
- λh was run with a stand-in melting temperature (the dataset has none), which tests the solver and not the model. It fitted 10,821 series and refused 627 where λ is not determined.
- In 542 λh fits checked against a brute-force grid search, none was worse than the search.

## Self-review before release
| Tried | Found | Outcome |
|---|---|---|
| Mixture table with 399 points, error in x | The page froze for 8 seconds | Fixed: closed-form leave-one-out for linear fits, and none above 120 points for iterative ones. Now 0.3 s |
| Fractions pasted under "Single solvents", or the reverse | Mixture models missing without explanation | Fixed: a hint names the right choice |
| Same heading twice | Merged silently | Fixed: a warning says they are treated as repeats |
| Printed report | The long data table was left out | Fixed: it opens before printing |
| Ranking when minimising error in x | The most soluble series decided alone | Fixed: errors are scaled per series |
| Wrong units, °C for K, percent, scaled values, empty cells, text in cells, decimal commas, no header | Handled, with line numbers in the errors | Covered by tests |
| One or two points, repeated temperatures, constant or falling solubility, melting point below the data | No crash, and a reason is shown | Covered by tests |

## Known limits
- Standard errors of J terms leave out the uncertainty of the pure-solvent values.
- λh standard errors are linear approximations and become unreliable when λ is poorly determined.
- No domain expert has reviewed the tool yet.
