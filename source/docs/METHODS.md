# Methods

T is the absolute temperature in K. x is the solubility as a mole fraction. R = 8.314462618 J/(mol K). Other solubility units can be fitted too, but the λh equation, ΔG and ΔS are then left out.

## Models for one solvent
- **van't Hoff:** ln x = A + B/T. A straight line when ln x is plotted against 1/T.
- **Modified Apelblat** [1]: ln x = A + B/T + C ln T. The extra term allows the line to curve.
- **Buchowski λh** [2]: ln[1 + λ(1 − x)/x] = λh(1/T − 1/Tm), where Tm is the melting temperature of the solute. The curve reaches x = 1 at Tm. The tool only searches for positive λ and h.

## Models for a binary solvent mixture
w1 and w2 = 1 − w1 are the fractions of the two solvents without the solute. x1 and x2 are the solubilities in the pure solvents.

- **Log-linear mixing:** ln x = w1 ln x1 + w2 ln x2. Nothing is fitted. It is the baseline the other models have to beat.
- **Jouyban-Acree** [3]: adds (w1 w2 / T) Σ Ji (w1 − w2)^i with one to three J terms, using the measured x1 and x2 at each temperature.
- **Jouyban-Acree-van't Hoff** [3]: the same, with ln x1 = A1 + B1/T and ln x2 = A2 + B2/T, so it also works between the measured temperatures.

The mixture models are fitted in two steps, as is usual in the literature: first the pure solvents, then the J terms by regression without an intercept. The standard errors of the J terms therefore treat the pure-solvent values as exact.

## Fitting
By default the sum of squared errors in ln x is minimised. This suits measurements whose relative error is about constant. You can minimise the error in x instead, which gives more weight to the highest solubilities. Papers use both, and the parameters differ slightly.

Models that are linear in ln x are solved by Householder QR. The others use the Levenberg-Marquardt method [4], and the λh fit starts from a scan over λ.

## Statistics
- **RAD** (also called ARD or MRD): the mean of |x − x_calc| / x, in percent.
- **RMSD:** the square root of the mean of (x − x_calc)². It is divided by the number of points, not by the degrees of freedom.
- **R²:** computed on ln x.
- **SE:** the standard error of a parameter, from the residual variance with n − p degrees of freedom. For the λh model it comes from a linear approximation.
- **p (C ≠ 0):** an F-test of the Apelblat equation against van't Hoff. A small value means the curvature is real, given the scatter.
- **AICc** [5]: rewards a close fit and penalises extra parameters. Lower is better. Differences below about 2 mean little.
- **Leave-one-out RAD:** each point is predicted by a fit that has not seen it. A value far above the RAD is a sign of overfitting.

## How a model is suggested
All series are compared together, with one common error variance, by AICc. If there are too few points for AICc, the leave-one-out RAD is used. When models score about the same (within 2 AICc units, or within 10% of the leave-one-out RAD), the one with fewer parameters is suggested.

## Thermodynamic functions
ln x is fitted against 1/T − 1/Thm, where Thm is the harmonic mean of the temperatures [6]. Then ΔH = −R × slope, ΔG = −R Thm × intercept and ΔS = (ΔH − ΔG)/Thm. The relative contributions are ζH = |ΔH| / (|ΔH| + |Thm ΔS|) and ζTS = 1 − ζH. These are apparent functions of dissolution over the measured range. They are not corrected for activity coefficients.

## Limitations
- The tool describes the data you enter. It cannot detect a wrong measurement, an unfinished equilibration, or a change of crystal form or solvate with temperature.
- With five temperatures per solvent, a three-parameter fit has only two degrees of freedom left. A tiny RAD then says little about the model.
- Don't use the equations far outside the measured temperatures.
- Standard errors reflect the scatter around the curve only, not systematic error.
- The suggested model is a statistical summary, not proof of a mechanism.

## References
1. Apelblat A., Manzurola E. J. Chem. Thermodyn. 1999, 31, 85–91. [doi:10.1006/jcht.1998.0424](https://doi.org/10.1006/jcht.1998.0424)
2. Buchowski H., Ksiazczak A., Pietrzyk S. J. Phys. Chem. 1980, 84, 975–979. [doi:10.1021/j100446a008](https://doi.org/10.1021/j100446a008)
3. Jouyban A. J. Pharm. Pharm. Sci. 2008, 11, 32–58. [doi:10.18433/J3PP4K](https://doi.org/10.18433/J3PP4K)
4. Marquardt D. W. J. Soc. Ind. Appl. Math. 1963, 11, 431–441. [doi:10.1137/0111030](https://doi.org/10.1137/0111030)
5. Hurvich C. M., Tsai C.-L. Biometrika 1989, 76, 297–307. [doi:10.1093/biomet/76.2.297](https://doi.org/10.1093/biomet/76.2.297)
6. Krug R. R., Hunter W. G., Grieger R. A. J. Phys. Chem. 1976, 80, 2335–2341. [doi:10.1021/j100562a006](https://doi.org/10.1021/j100562a006)
