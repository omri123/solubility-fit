"""Independent reference fits with numpy/scipy. Writes tests/unit/reference.json.

Run: python reference/generate.py   (needs numpy and scipy; never shipped)
"""
import csv, json, pathlib
import numpy as np
from scipy.optimize import least_squares
from scipy import stats

ROOT = pathlib.Path(__file__).resolve().parent.parent


np.seterr(all="ignore")  # poor λh starting points overflow and are discarded


def load(name):
    rows = list(csv.reader(open(ROOT / "samples" / name)))
    head, body = rows[0], rows[1:]
    if head[0].startswith("T"):
        T = [float(r[0]) for r in body]
        return {h: (np.array(T), np.array([float(r[j + 1]) for r in body])) for j, h in enumerate(head[1:])}
    T = np.array([float(h.replace(" K", "")) for h in head[1:]])
    return {r[0]: (T, np.array([float(v) for v in r[1:]])) for r in body}


def finish(f, p0, x, objective, transform=None):
    """Minimise in ln x or x with tight tolerances, from the given start, then report natural parameters."""
    g = np.log if objective == "ln" else (lambda v: v)
    s = 1.0 if objective == "ln" else x.max()
    fun = lambda p: (g(f(p)) - g(x)) / s
    # Central differences: the default forward differences stop short when the parameters are weakly determined.
    def jac(p):
        J = []
        for j in range(len(p)):
            h = 6e-6 * max(abs(p[j]), 1e-2)
            a, b = np.array(p, float), np.array(p, float); a[j] += h; b[j] -= h
            J.append((fun(a) - fun(b)) / (2 * h))
        return np.array(J).T
    r = least_squares(fun, p0, jac=jac, x_scale="jac", method="lm", xtol=1e-15, ftol=1e-15, gtol=1e-15, max_nfev=2000)
    r = least_squares(fun, r.x, jac=jac, x_scale="jac", method="lm", xtol=1e-15, ftol=1e-15, gtol=1e-15, max_nfev=2000)
    natural = transform or (lambda p: p)
    beta = natural(r.x)
    rss = float(np.sum((g(f(r.x)) - g(x)) ** 2))
    # Covariance from a complex-step-free central difference in the natural parameters
    def numjac(h_rel=1e-6):
        J = []
        for j in range(len(r.x)):
            h = h_rel * max(abs(r.x[j]), 1e-3)
            a, b = r.x.copy(), r.x.copy(); a[j] += h; b[j] -= h
            J.append((g(f(a)) - g(f(b))) / (2 * h))
        return np.array(J).T
    def natjac(h_rel=1e-6):
        J = []
        for j in range(len(r.x)):
            h = h_rel * max(abs(r.x[j]), 1e-3)
            a, b = r.x.copy(), r.x.copy(); a[j] += h; b[j] -= h
            J.append((natural(a) - natural(b)) / (2 * h))
        return np.array(J).T
    df = len(x) - len(r.x)
    cov = np.linalg.inv(numjac().T @ numjac()) * rss / df
    N = natjac()
    se = np.sqrt(np.diag(N @ cov @ N.T))
    c = f(r.x)
    return dict(params=[float(v) for v in beta], se=[float(v) for v in se], rss=rss,
                rad=float(100 * np.mean(abs(x - c) / x)), rmsd=float(np.sqrt(np.mean((x - c) ** 2))))


def vanthoff(T, x, obj):
    u = 1 / T - np.mean(1 / T)
    b, a = np.polyfit(u, np.log(x), 1)
    m = np.mean(1 / T)
    return finish(lambda p: np.exp(p[0] + 1000 * p[1] * u), [a, b / 1000], x, obj, lambda p: np.array([p[0] - 1000 * p[1] * m, 1000 * p[1]]))


def apelblat(T, x, obj):
    Tr = np.mean(T)
    # Clarke-Glew style variables: 1, (1/T - 1/Tr), ln(T/Tr) + Tr/T - 1
    u, v = 1 / T - 1 / Tr, np.log(T / Tr) + Tr / T - 1
    M = np.column_stack([np.ones_like(T), 1000 * u, 100 * v])
    p0 = np.linalg.lstsq(M, np.log(x), rcond=None)[0]
    def nat(p):
        a, b, c = p[0], 1000 * p[1], 100 * p[2]
        return np.array([a - b / Tr - c * np.log(Tr) - c, b + c * Tr, c])
    return finish(lambda p: np.exp(M @ p), p0, x, obj, nat)


def lambdah(T, x, Tm, obj):
    f = lambda p: np.exp(p[0]) / (np.expm1(np.exp(p[1]) * 1000 * (1 / T - 1 / Tm)) + np.exp(p[0]))
    best = None
    for l in np.arange(-6, 5, 1.0):  # multi-start over ln λ
        for q in np.arange(0, 3.5, 0.5):
            try:
                r = finish(f, [l, q], x, obj, lambda p: np.array([np.exp(p[0]), 1000 * np.exp(p[1] - p[0])]))
            except Exception:
                continue
            if np.all(np.isfinite(r["params"])) and (best is None or r["rss"] < best["rss"]):
                best = r
    return best


def mixture(data, terms, obj, vh):
    keys = [k for k in data if 0 < float(k) < 1]
    one = next(k for k in data if float(k) == 1); zero = next(k for k in data if float(k) == 0)
    W, T, X, off = [], [], [], []
    fit = {}
    if vh:
        for k in (one, zero):
            fit[k] = vanthoff(*data[k], obj)["params"]
    for k in keys:
        w = float(k)
        for i, t in enumerate(data[k][0]):
            W.append(w); T.append(t); X.append(data[k][1][i])
            a = fit[one][0] + fit[one][1] / t if vh else np.log(data[one][1][i])
            b = fit[zero][0] + fit[zero][1] / t if vh else np.log(data[zero][1][i])
            off.append(w * a + (1 - w) * b)
    W, T, X, off = map(np.array, (W, T, X, off))
    M = np.column_stack([W * (1 - W) / T * (2 * W - 1) ** i for i in range(terms)])
    p0 = np.linalg.lstsq(M, np.log(X) - off, rcond=None)[0]
    return finish(lambda p: np.exp(off + M @ p), p0, X, obj)


out = {"tCritical": {str(d): float(stats.t.ppf(0.975, d)) for d in (1, 2, 3, 8, 30, 200)},
       "fTail": [[F, a, b, float(stats.f.sf(F, a, b))] for F, a, b in [(0.5, 1, 2), (4, 1, 8), (30, 1, 8), (200, 1, 2), (3, 2, 40)]],
       "series": [], "mixture": []}
Tm = {"omeprazole-sulfide.csv": 392.15}
for name in sorted(p.name for p in (ROOT / "samples").glob("*.csv")):
    data = load(name)
    for obj in ("ln", "x"):
        for s, (T, x) in data.items():
            e = dict(sample=name, series=s, objective=obj, vanthoff=vanthoff(T, x, obj), apelblat=apelblat(T, x, obj))
            if name in Tm: e["lambdah"] = lambdah(T, x, Tm[name], obj)
            out["series"].append(e)
        if "0" in {str(int(float(k))) for k in data if k.replace(".", "").isdigit()}:
            for vh in (False, True):
                for terms in (1, 2, 3):
                    out["mixture"].append(dict(sample=name, objective=obj, vh=vh, terms=terms, fit=mixture(data, terms, obj, vh)))
json.dump(out, open(ROOT / "tests/unit/reference.json", "w"), indent=1)
print(len(out["series"]), "series,", len(out["mixture"]), "mixture fits")
