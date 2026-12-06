// A small quantum chemistry program in plain JavaScript: closed-shell Hartree-Fock (RHF) and singly-excited-state
// theory (CIS, also known as TDA) for the lowest excited singlet states, with oscillator strengths for an absorption spectrum.
//
// Runs as a Web Worker (quantum.html starts it) and in Node (for the tests in tools/check-qchem.mjs).
//
// What it does, in order:
//   1. builds the Gaussian basis (STO-3G, 3-21G, 6-31G or 6-31G*, H to Ar) on the atoms you give it
//   2. computes the overlap, kinetic, nuclear-attraction and dipole integrals, and all two-electron integrals (McMurchie-Davidson)
//   3. solves the Hartree-Fock equations (core/GWH guess, DIIS acceleration)
//   4. builds the CIS matrix from the molecular-orbital integrals and finds its lowest roots (full diagonalisation or Davidson)
//   5. turns each root into an excitation energy, a wavelength and an oscillator strength f = 2/3 * omega * |transition dipole|^2
//
// Units inside: atomic units (Bohr, Hartree). Input coordinates are in Angstrom.
'use strict';

let BASIS_LIB; if (typeof importScripts === 'function') { importScripts('qchem-basis.js'); BASIS_LIB = QCHEM_BASIS; } else BASIS_LIB = require('./qchem-basis.js');

const BOHR = 0.529177210903;        // Angstrom per Bohr
const HARTREE_EV = 27.211386245988; // eV per Hartree
const SYMBOLS = ['', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar'];
const Z_OF = {}; SYMBOLS.forEach((s, i) => { if (s) Z_OF[s] = i; });
const DF = [1, 1, 3, 15, 105, 945];  // (2L-1)!!

// ------------------------------------------------------------------------------------------------------------------------
// Linear algebra: symmetric eigenproblem (Householder tridiagonalisation + implicit QL, after the public-domain JAMA code)
// ------------------------------------------------------------------------------------------------------------------------
function eigSym(A, n) {   // A: flat n*n symmetric. Returns { w (ascending), V } where column k of V (V[i*n+k]) is eigenvector k.
  const V = []; for (let i = 0; i < n; i++) V.push(Float64Array.from(A.subarray(i * n, (i + 1) * n)));
  const d = new Float64Array(n), e = new Float64Array(n);
  if (n === 1) { return { w: Float64Array.of(A[0]), V: Float64Array.of(1) }; }
  // tred2
  for (let j = 0; j < n; j++) d[j] = V[n - 1][j];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) { e[i] = d[i - 1]; for (let j = 0; j < i; j++) { d[j] = V[i - 1][j]; V[i][j] = 0; V[j][i] = 0; } }
    else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1], g = Math.sqrt(h); if (f > 0) g = -g;
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j]; V[j][i] = f; g = e[j] + V[j][j] * f;
        for (let k = j + 1; k <= i - 1; k++) { g += V[k][j] * d[k]; e[k] += V[k][j] * f; }
        e[j] = g;
      }
      f = 0; for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h); for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) { f = d[j]; g = e[j]; for (let k = j; k <= i - 1; k++) V[k][j] -= (f * e[k] + g * d[k]); d[j] = V[i - 1][j]; V[i][j] = 0; }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[n - 1][i] = V[i][i]; V[i][i] = 1; const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[k][i + 1] / h;
      for (let j = 0; j <= i; j++) { let g = 0; for (let k = 0; k <= i; k++) g += V[k][i + 1] * V[k][j]; for (let k = 0; k <= i; k++) V[k][j] -= g * d[k]; }
    }
    for (let k = 0; k <= i; k++) V[k][i + 1] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[n - 1][j]; V[n - 1][j] = 0; }
  V[n - 1][n - 1] = 1; e[0] = 0;
  // tql2
  for (let i = 1; i < n; i++) e[i - 1] = e[i]; e[n - 1] = 0;
  let f = 0, tst1 = 0; const eps = Math.pow(2, -52);
  for (let l = 0; l < n; l++) {
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l; while (m < n) { if (Math.abs(e[m]) <= eps * tst1) break; m++; }
    if (m > l) {
      let iter = 0;
      do {
        if (++iter > 200) throw new Error('The eigenvalue solver did not converge.');
        let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1); if (p < 0) r = -r;
        d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r); const dl1 = d[l + 1]; let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h; f += h;
        p = d[m]; let c = 1, c2 = c, c3 = c; const el1 = e[l + 1]; let s = 0, s2 = 0;
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s; g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]); e[i + 1] = s * r; s = e[i] / r; c = p / r; p = c * d[i] - s * g; d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0; k < n; k++) { h = V[k][i + 1]; V[k][i + 1] = s * V[k][i] + c * h; V[k][i] = c * V[k][i] - s * h; }
        }
        p = -s * s2 * c3 * el1 * e[l] / dl1; e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] += f; e[l] = 0;
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => d[a] - d[b]), w = new Float64Array(n), out = new Float64Array(n * n);
  order.forEach((k, j) => { w[j] = d[k]; for (let i = 0; i < n; i++) out[i * n + j] = V[i][k]; });
  return { w, V: out };
}
function matmul(A, B, n, m, k) {   // (n x m) times (m x k)
  const C = new Float64Array(n * k);
  for (let i = 0; i < n; i++) for (let l = 0; l < m; l++) { const a = A[i * m + l]; if (a === 0) continue; for (let j = 0; j < k; j++) C[i * k + j] += a * B[l * k + j]; }
  return C;
}
function transpose(A, n, m) { const T = new Float64Array(n * m); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) T[j * n + i] = A[i * m + j]; return T; }

// ------------------------------------------------------------------------------------------------------------------------
// The Boys function F_n(x), from a table with a Taylor expansion (accurate to about 1e-12)
// ------------------------------------------------------------------------------------------------------------------------
const FMAXN = 20, TB_STEP = 0.1, TB_X = 36, TB_NX = Math.round(TB_X / TB_STEP) + 1, TB_TAYLOR = 7;
const BOYS_TABLE = (() => {
  const t = new Float64Array(TB_NX * (FMAXN + TB_TAYLOR + 1));
  const exact = (n, x) => { let term = 1 / (2 * n + 1), sum = term; for (let k = 1; k < 400; k++) { term *= 2 * x / (2 * n + 2 * k + 1); sum += term; if (term < 1e-17 * sum) break; } return Math.exp(-x) * sum; };
  for (let k = 0; k < TB_NX; k++) { const x = k * TB_STEP; for (let n = 0; n <= FMAXN + TB_TAYLOR; n++) t[k * (FMAXN + TB_TAYLOR + 1) + n] = exact(n, x); }
  return t;
})();
const BOYS_W = FMAXN + TB_TAYLOR + 1;
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function boys(nmax, x, out) {
  if (x >= TB_X - 1) {   // large x: upward recursion from F_0
    const ex = Math.exp(-x); out[0] = 0.5 * Math.sqrt(Math.PI / x);
    for (let n = 0; n < nmax; n++) out[n + 1] = ((2 * n + 1) * out[n] - ex) / (2 * x);
    return;
  }
  const k = Math.round(x / TB_STEP), dx = k * TB_STEP - x, base = k * BOYS_W; let top = 0, pw = 1;
  for (let m = 0; m < TB_TAYLOR; m++) { top += BOYS_TABLE[base + nmax + m] * pw / FACT[m]; pw *= dx; }
  out[nmax] = top; const ex = Math.exp(-x);
  for (let n = nmax; n > 0; n--) out[n - 1] = (2 * x * out[n] + ex) / (2 * n - 1);
}

// ------------------------------------------------------------------------------------------------------------------------
// Basis set and shell pairs
// ------------------------------------------------------------------------------------------------------------------------
function cartList(L) { const r = []; for (let l = L; l >= 0; l--) for (let m = L - l; m >= 0; m--) r.push([l, m, L - l - m]); return r; }
function buildBasis(atoms, name) {
  const lib = BASIS_LIB[name]; if (!lib) throw new Error('Unknown basis set ' + name);
  const shells = []; let nbf = 0;
  atoms.forEach((at, ia) => {
    const sh = lib[at.sym]; if (!sh) throw new Error(`The ${name} basis set has no ${at.sym}. Elements H to Ar are supported.`);
    sh.forEach(([L, prims]) => {
      const exps = prims.map(p => p[0]), coefs = prims.map(p => p[1] * Math.pow(2 * p[0] / Math.PI, 0.75) * Math.pow(4 * p[0], L / 2) / Math.sqrt(DF[L]));
      const cart = cartList(L); shells.push({ atom: ia, L, exps, coefs, center: [at.x, at.y, at.z], cart, nf: cart.length, off: nbf }); nbf += cart.length;
    });
  });
  return { shells, nbf };
}
const HER = []; for (let L = 0; L <= 12; L++) { const t = [], u = [], v = []; for (let a = 0; a <= L; a++) for (let b = 0; a + b <= L; b++) for (let c = 0; a + b + c <= L; c++) { t.push(a); u.push(b); v.push(c); } HER[L] = { t, u, v, n: t.length }; }

function hermiteE(imax, jmax, a, b, XAB, XPA, XPB, p) {   // E[(i*(jmax+1)+j)*(tmax+1)+t]
  const tmax = imax + jmax, T = tmax + 1, E = new Float64Array((imax + 1) * (jmax + 1) * T), at = (i, j, t) => (i * (jmax + 1) + j) * T + t, mu = a * b / p, inv2p = 0.5 / p;
  E[at(0, 0, 0)] = Math.exp(-mu * XAB * XAB);
  for (let j = 0; j < jmax; j++) for (let t = 0; t <= j + 1; t++) { let v = XPB * (t <= j ? E[at(0, j, t)] : 0); if (t > 0) v += inv2p * E[at(0, j, t - 1)]; if (t + 1 <= j) v += (t + 1) * E[at(0, j, t + 1)]; E[at(0, j + 1, t)] = v; }
  for (let i = 0; i < imax; i++) for (let j = 0; j <= jmax; j++) for (let t = 0; t <= i + j + 1; t++) { let v = XPA * (t <= i + j ? E[at(i, j, t)] : 0); if (t > 0) v += inv2p * E[at(i, j, t - 1)]; if (t + 1 <= i + j) v += (t + 1) * E[at(i, j, t + 1)]; E[at(i + 1, j, t)] = v; }
  return { E, at, T };
}
function makePair(sa, sb) {
  const La = sa.L, Lb = sb.L, prims = [];
  for (let ka = 0; ka < sa.exps.length; ka++) for (let kb = 0; kb < sb.exps.length; kb++) {
    const a = sa.exps[ka], b = sb.exps[kb], p = a + b, P = [0, 1, 2].map(d => (a * sa.center[d] + b * sb.center[d]) / p), c = sa.coefs[ka] * sb.coefs[kb];
    const ex = [0, 1, 2].map(d => hermiteE(La, Lb + 2, a, b, sa.center[d] - sb.center[d], P[d] - sa.center[d], P[d] - sb.center[d], p));
    const kab = Math.abs(c * ex[0].E[0] * ex[1].E[0] * ex[2].E[0]); if (kab < 1e-16) continue;
    prims.push({ a, b, p, P, c, ex });
  }
  return { A: sa, B: sb, La, Lb, Lab: La + Lb, nfa: sa.nf, nfb: sb.nf, prims };
}
function attachHermite(pr, fnorm) {   // Hermite expansion coefficients for every function pair, with the function normalisation folded in
  const { A, B, Lab } = pr, her = HER[Lab], nh = her.n;
  pr.nh = nh;
  for (const q of pr.prims) {
    const H = new Float64Array(pr.nfa * pr.nfb * nh), Hs = new Float64Array(H.length);
    for (let fa = 0; fa < pr.nfa; fa++) for (let fb = 0; fb < pr.nfb; fb++) {
      const [l1, m1, n1] = A.cart[fa], [l2, m2, n2] = B.cart[fb], nrm = fnorm[A.off + fa] * fnorm[B.off + fb], o = (fa * pr.nfb + fb) * nh;
      for (let h = 0; h < nh; h++) {
        const t = her.t[h], u = her.u[h], v = her.v[h]; if (t > l1 + l2 || u > m1 + m2 || v > n1 + n2) continue;
        const val = q.c * nrm * q.ex[0].E[q.ex[0].at(l1, l2, t)] * q.ex[1].E[q.ex[1].at(m1, m2, u)] * q.ex[2].E[q.ex[2].at(n1, n2, v)];
        H[o + h] = val; Hs[o + h] = ((t + u + v) & 1) ? -val : val;
      }
    }
    q.H = H; q.Hs = Hs;
  }
}

// ------------------------------------------------------------------------------------------------------------------------
// Hermite Coulomb integrals R_tuv and the four-index (electron repulsion) integrals
// ------------------------------------------------------------------------------------------------------------------------
const RWORK = new Float64Array(14 * 14 * 14 * 14), FBUF = new Float64Array(FMAXN + 2);
function computeR(L, alpha, X, Y, Z) {   // returns RWORK, with R^0_{tuv} at (t*S+u)*S+v, S = L+1
  const S = L + 1, S2 = S * S, S3 = S2 * S, r2 = X * X + Y * Y + Z * Z; boys(L, alpha * r2, FBUF);
  let fac = 1; for (let n = 0; n <= L; n++) { RWORK[n * S3] = fac * FBUF[n]; fac *= -2 * alpha; }
  for (let tot = 1; tot <= L; tot++) for (let t = 0; t <= tot; t++) for (let u = 0; u + t <= tot; u++) {
    const v = tot - t - u;
    for (let n = 0; n <= L - tot; n++) {
      let val;
      if (t > 0) { val = X * RWORK[(n + 1) * S3 + (t - 1) * S2 + u * S + v]; if (t > 1) val += (t - 1) * RWORK[(n + 1) * S3 + (t - 2) * S2 + u * S + v]; }
      else if (u > 0) { val = Y * RWORK[(n + 1) * S3 + (u - 1) * S + v]; if (u > 1) val += (u - 1) * RWORK[(n + 1) * S3 + (u - 2) * S + v]; }
      else { val = Z * RWORK[(n + 1) * S3 + (v - 1)]; if (v > 1) val += (v - 1) * RWORK[(n + 1) * S3 + (v - 2)]; }
      RWORK[n * S3 + t * S2 + u * S + v] = val;
    }
  }
  return RWORK;
}
const TWO_PI_52 = 2 * Math.pow(Math.PI, 2.5), TBUF = new Float64Array(64 * 64);
function quartet(bra, ket, out) {   // out[(fa*nfb+fb)*(nfc*nfd) + fc*nfd+fd]
  const nab = bra.nfa * bra.nfb, ncd = ket.nfa * ket.nfb, nhb = bra.nh, nhk = ket.nh, L = bra.Lab + ket.Lab, S = L + 1, hb = HER[bra.Lab], hk = HER[ket.Lab];
  out.fill(0, 0, nab * ncd);
  const bh = new Int32Array(nhb), bk = new Int32Array(nhk);
  for (let h = 0; h < nhb; h++) bh[h] = (hb.t[h] * S + hb.u[h]) * S + hb.v[h];
  for (let k = 0; k < nhk; k++) bk[k] = (hk.t[k] * S + hk.u[k]) * S + hk.v[k];
  for (const pb of bra.prims) for (const pk of ket.prims) {
    const p = pb.p, q = pk.p, alpha = p * q / (p + q), pref = TWO_PI_52 / (p * q * Math.sqrt(p + q));
    const R = computeR(L, alpha, pb.P[0] - pk.P[0], pb.P[1] - pk.P[1], pb.P[2] - pk.P[2]);
    const Hb = pb.H, Hs = pk.Hs;
    for (let ab = 0; ab < nab; ab++) {
      const ob = ab * nhb;
      for (let k = 0; k < nhk; k++) { let s = 0; const bkk = bk[k]; for (let h = 0; h < nhb; h++) s += Hb[ob + h] * R[bh[h] + bkk]; TBUF[k] = s; }
      for (let cd = 0; cd < ncd; cd++) { const oc = cd * nhk; let s = 0; for (let k = 0; k < nhk; k++) s += TBUF[k] * Hs[oc + k]; out[ab * ncd + cd] += pref * s; }
    }
  }
}

// ------------------------------------------------------------------------------------------------------------------------
// One-electron integrals
// ------------------------------------------------------------------------------------------------------------------------
function oneElectron(pairs, atoms, nbf) {
  const S = new Float64Array(nbf * nbf), T = new Float64Array(nbf * nbf), V = new Float64Array(nbf * nbf), D = [0, 1, 2].map(() => new Float64Array(nbf * nbf));
  for (const pr of pairs) {
    const { A, B } = pr;
    for (const q of pr.prims) {
      const [ex, ey, ez] = q.ex, sp = Math.pow(Math.PI / q.p, 1.5) * q.c, b = q.b;
      // nuclear attraction R tables for this primitive pair: one per nucleus
      const her = HER[pr.Lab], Rn = atoms.map(at => { const r = computeR(pr.Lab, q.p, q.P[0] - at.x, q.P[1] - at.y, q.P[2] - at.z), S1 = pr.Lab + 1, out = new Float64Array(her.n); for (let h = 0; h < her.n; h++) out[h] = r[(her.t[h] * S1 + her.u[h]) * S1 + her.v[h]]; return out; });
      for (let fa = 0; fa < pr.nfa; fa++) for (let fb = 0; fb < pr.nfb; fb++) {
        const [l1, m1, n1] = A.cart[fa], [l2, m2, n2] = B.cart[fb], mu = A.off + fa, nu = B.off + fb;
        const sx = ex.E[ex.at(l1, l2, 0)], sy = ey.E[ey.at(m1, m2, 0)], sz = ez.E[ez.at(n1, n2, 0)];
        const d2 = (E, j, i0, o) => (j >= 2 ? j * (j - 1) * E.E[E.at(i0, j - 2, 0)] : 0) - 2 * b * (2 * j + 1) * E.E[E.at(i0, j, 0)] + 4 * b * b * E.E[E.at(i0, j + 2, 0)];
        const tx = d2(ex, l2, l1), ty = d2(ey, m2, m1), tz = d2(ez, n2, n1);
        const idx = mu * nbf + nu, s = sp * sx * sy * sz;
        S[idx] += s; T[idx] += -0.5 * sp * (tx * sy * sz + sx * ty * sz + sx * sy * tz);
        D[0][idx] += sp * (ex.E[ex.at(l1, l2, 1)] + q.P[0] * sx) * sy * sz; D[1][idx] += sp * sx * (ey.E[ey.at(m1, m2, 1)] + q.P[1] * sy) * sz; D[2][idx] += sp * sx * sy * (ez.E[ez.at(n1, n2, 1)] + q.P[2] * sz);
        let vv = 0;
        for (let h = 0; h < her.n; h++) {
          const t = her.t[h], u = her.u[h], v = her.v[h]; if (t > l1 + l2 || u > m1 + m2 || v > n1 + n2) continue;
          const eh = ex.E[ex.at(l1, l2, t)] * ey.E[ey.at(m1, m2, u)] * ez.E[ez.at(n1, n2, v)]; if (eh === 0) continue;
          for (let c = 0; c < atoms.length; c++) vv -= atoms[c].Z * eh * Rn[c][h];
        }
        V[idx] += vv * q.c * 2 * Math.PI / q.p;
      }
    }
  }
  for (const M of [S, T, V, D[0], D[1], D[2]]) for (let i = 0; i < nbf; i++) for (let j = 0; j < i; j++) M[j * nbf + i] = M[i * nbf + j];   // fill the upper triangle (only mu >= nu was computed)
  return { S, T, V, D };
}

// ------------------------------------------------------------------------------------------------------------------------
// The calculation
// ------------------------------------------------------------------------------------------------------------------------
function pairIndex(i, j) { return i >= j ? i * (i + 1) / 2 + j : j * (j + 1) / 2 + i; }

function runCalculation(input, cb = {}) {
  const t0 = Date.now(), progress = cb.progress || (() => {}), log = cb.log || (() => {}), cancelled = cb.cancelled || (() => false);
  const atoms = input.atoms.map(a => ({ sym: a.sym, Z: Z_OF[a.sym], x: a.x / BOHR, y: a.y / BOHR, z: a.z / BOHR }));
  if (atoms.some(a => !a.Z)) throw new Error('Unsupported element. Supported: H to Ar.');
  const charge = input.charge | 0, nelec = atoms.reduce((t, a) => t + a.Z, 0) - charge;
  if (nelec < 1) throw new Error('There are no electrons to calculate.');
  const open = nelec % 2 === 1;   // one unpaired electron: a doublet, done with unrestricted Hartree-Fock
  const nocc = open ? (nelec + 1) / 2 : nelec / 2, basisName = input.basis || '6-31G', nroots = Math.max(1, input.nroots || 10);
  const { shells, nbf } = buildBasis(atoms, basisName), nmax = input.maxBasis || 120;
  if (nbf > nmax) throw new Error(`This molecule needs ${nbf} basis functions with ${basisName}; this page's limit is ${nmax}. Choose a smaller basis set (STO-3G) or a smaller molecule.`);
  if (nocc >= nbf) throw new Error('The basis set has too few functions for this molecule.');
  const nvir = nbf - nocc;
  let enuc = 0; for (let i = 0; i < atoms.length; i++) for (let j = 0; j < i; j++) enuc += atoms[i].Z * atoms[j].Z / Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
  log(`${atoms.length} atoms, ${nelec} electrons${open ? ' (open shell, doublet)' : ''}, ${basisName}: ${nbf} basis functions, ${nocc} occupied orbitals`);

  // shell pairs (shell index of A >= shell index of B)
  progress('Integrals', 0, 'Building shell pairs');
  const pairs = []; for (let i = 0; i < shells.length; i++) for (let j = 0; j <= i; j++) pairs.push(makePair(shells[i], shells[j]));
  const one = oneElectron(pairs, atoms, nbf);
  const fnorm = new Float64Array(nbf); for (let i = 0; i < nbf; i++) fnorm[i] = 1 / Math.sqrt(one.S[i * nbf + i]);
  for (const M of [one.S, one.T, one.V, one.D[0], one.D[1], one.D[2]]) for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) M[i * nbf + j] *= fnorm[i] * fnorm[j];
  for (const pr of pairs) attachHermite(pr, fnorm);

  // two-electron integrals, packed (mu>=nu, la>=si, pair>=pair), with Schwarz screening
  const np = nbf * (nbf + 1) / 2, eri = new Float64Array(np * (np + 1) / 2), maxNf = 6;
  const buf = new Float64Array((maxNf * maxNf) * (maxNf * maxNf)), Q = new Float64Array(pairs.length);
  for (let P = 0; P < pairs.length; P++) { const pr = pairs[P]; quartet(pr, pr, buf); let m = 0; const n = pr.nfa * pr.nfb; for (let k = 0; k < n; k++) m = Math.max(m, Math.abs(buf[k * n + k])); Q[P] = Math.sqrt(m); }
  let last = Date.now(), skipped = 0, done = 0; const totalWork = pairs.length * pairs.length / 2;
  for (let P = 0; P < pairs.length; P++) {
    const bra = pairs[P];
    for (let R = 0; R <= P; R++) {
      if (Q[P] * Q[R] < 1e-11) { skipped++; continue; }
      const ket = pairs[R]; quartet(bra, ket, buf);
      const ncd = ket.nfa * ket.nfb;
      for (let fa = 0; fa < bra.nfa; fa++) for (let fb = 0; fb < bra.nfb; fb++) {
        const mu = bra.A.off + fa, nu = bra.B.off + fb; if (mu < nu) continue; const pab = mu * (mu + 1) / 2 + nu;
        for (let fc = 0; fc < ket.nfa; fc++) for (let fd = 0; fd < ket.nfb; fd++) {
          const la = ket.A.off + fc, si = ket.B.off + fd; if (la < si) continue; const pcd = la * (la + 1) / 2 + si;
          eri[pab >= pcd ? pab * (pab + 1) / 2 + pcd : pcd * (pcd + 1) / 2 + pab] = buf[(fa * bra.nfb + fb) * ncd + fc * ket.nfb + fd];
        }
      }
    }
    done += P + 1;
    const now = Date.now(); if (now - last > 150) { last = now; progress('Integrals', Math.min(0.99, done / totalWork), `Two-electron integrals ${Math.round(100 * done / totalWork)}%`); if (cancelled()) throw new Error('Cancelled'); }
  }
  log(`Integrals done in ${((Date.now() - t0) / 1000).toFixed(1)} s (${Math.round(100 * skipped / (pairs.length * (pairs.length + 1) / 2))}% of shell quartets skipped as negligible)`);
  const pidx = new Int32Array(nbf * nbf); for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) pidx[i * nbf + j] = pairIndex(i, j);

  if (open) return runOpen({ atoms, nbf, nA: nocc, nB: nocc - 1, eri, one, enuc, basisName, nroots, input, progress, log, cancelled, t0, np, nelec });

  // --- Hartree-Fock ---
  const { S, T, V } = one, H = new Float64Array(nbf * nbf); for (let i = 0; i < H.length; i++) H[i] = T[i] + V[i];
  const eS = eigSym(S, nbf); if (eS.w[0] < 1e-8) throw new Error('The basis functions are almost linearly dependent (is the geometry sensible, with no atoms on top of each other?).');
  const X = new Float64Array(nbf * nbf);
  for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) { let s = 0; for (let k = 0; k < nbf; k++) s += eS.V[i * nbf + k] * eS.V[j * nbf + k] / Math.sqrt(eS.w[k]); X[i * nbf + j] = s; }
  const XT = transpose(X, nbf, nbf);
  const diag = F => { const Fp = matmul(XT, matmul(F, X, nbf, nbf, nbf), nbf, nbf, nbf), e = eigSym(Fp, nbf); return { w: e.w, C: matmul(X, e.V, nbf, nbf, nbf) }; };
  const density = C => { const P = new Float64Array(nbf * nbf); for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < nocc; k++) s += C[i * nbf + k] * C[j * nbf + k]; P[i * nbf + j] = P[j * nbf + i] = 2 * s; } return P; };
  const fock = P => {   // F = H + J - K/2, accumulated from the unique integrals, using all eight permutations of each
    const J = new Float64Array(nbf * nbf), K = new Float64Array(nbf * nbf); let idx = 0;
    for (let a = 0; a < nbf; a++) for (let b = 0; b <= a; b++) {
      const pab = a * (a + 1) / 2 + b;
      for (let c = 0; c <= a; c++) for (let d = 0, dm = (c === a ? b : c); d <= dm; d++) {
        const x0 = eri[idx++]; if (x0 === 0) continue;
        const pcd = c * (c + 1) / 2 + d; let x = x0; if (a === b) x *= 0.5; if (c === d) x *= 0.5; if (pab === pcd) x *= 0.5;
        // (ab|cd): Coulomb J_ab += x P_cd (and the symmetry-related ones), exchange K_ac += x P_bd (and its relatives)
        J[a * nbf + b] += x * P[c * nbf + d]; J[b * nbf + a] += x * P[c * nbf + d]; J[a * nbf + b] += x * P[d * nbf + c]; J[b * nbf + a] += x * P[d * nbf + c];
        J[c * nbf + d] += x * P[a * nbf + b]; J[d * nbf + c] += x * P[a * nbf + b]; J[c * nbf + d] += x * P[b * nbf + a]; J[d * nbf + c] += x * P[b * nbf + a];
        K[a * nbf + c] += x * P[b * nbf + d]; K[b * nbf + c] += x * P[a * nbf + d]; K[a * nbf + d] += x * P[b * nbf + c]; K[b * nbf + d] += x * P[a * nbf + c];
        K[c * nbf + a] += x * P[d * nbf + b]; K[d * nbf + a] += x * P[c * nbf + b]; K[c * nbf + b] += x * P[d * nbf + a]; K[d * nbf + b] += x * P[c * nbf + a];
      }
    }
    const F = new Float64Array(nbf * nbf); for (let i = 0; i < F.length; i++) F[i] = H[i] + J[i] - 0.5 * K[i]; return F;
  };
  // starting guess: generalised Wolfsberg-Helmholz
  let F = new Float64Array(nbf * nbf); for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) F[i * nbf + j] = i === j ? H[i * nbf + i] : 0.875 * S[i * nbf + j] * (H[i * nbf + i] + H[j * nbf + j]);
  let { w: eps, C } = diag(F), P = density(C), Eold = 0, E = 0, converged = false, iter = 0;
  const diisF = [], diisE = [];
  for (iter = 1; iter <= 120; iter++) {
    F = fock(P);
    E = enuc; for (let i = 0; i < nbf * nbf; i++) E += 0.5 * P[i] * (H[i] + F[i]);
    const FPS = matmul(F, matmul(P, S, nbf, nbf, nbf), nbf, nbf, nbf), SPF = transpose(FPS, nbf, nbf), err = new Float64Array(nbf * nbf);
    for (let i = 0; i < err.length; i++) err[i] = FPS[i] - SPF[i];
    const errO = matmul(XT, matmul(err, X, nbf, nbf, nbf), nbf, nbf, nbf); let rms = 0; for (let i = 0; i < errO.length; i++) rms += errO[i] * errO[i]; rms = Math.sqrt(rms / errO.length);
    progress('SCF', Math.min(0.99, iter / 25), `SCF iteration ${iter}: E = ${E.toFixed(8)} Eh`);
    log(`  SCF ${iter}: E = ${E.toFixed(9)}  rms error ${rms.toExponential(1)}`);
    if (Math.abs(E - Eold) < 1e-9 && rms < 1e-7) { converged = true; break; }
    Eold = E; diisF.push(F); diisE.push(errO); if (diisF.length > 8) { diisF.shift(); diisE.shift(); }
    let Fuse = F;
    if (diisF.length >= 2) {   // DIIS: the combination of earlier Fock matrices with the smallest error
      const m = diisF.length, B = new Float64Array((m + 1) * (m + 1)), rhs = new Float64Array(m + 1); rhs[m] = -1;
      for (let i = 0; i < m; i++) { for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < diisE[i].length; k++) s += diisE[i][k] * diisE[j][k]; B[i * (m + 1) + j] = B[j * (m + 1) + i] = s; } B[i * (m + 1) + m] = B[m * (m + 1) + i] = -1; }
      const sol = solveLinear(B, rhs, m + 1);
      if (sol) { Fuse = new Float64Array(nbf * nbf); for (let i = 0; i < m; i++) for (let k = 0; k < Fuse.length; k++) Fuse[k] += sol[i] * diisF[i][k]; }
    }
    const dd = diag(Fuse); eps = dd.w; C = dd.C; const Pn = density(C);
    if (iter < 3) { for (let i = 0; i < P.length; i++) P[i] = 0.5 * P[i] + 0.5 * Pn[i]; } else P = Pn;   // a little damping at the start
    if (cancelled()) throw new Error('Cancelled');
  }
  if (!converged) throw new Error('The Hartree-Fock calculation did not converge. Try a smaller basis set or check the geometry.');
  { const dd = diag(F); eps = dd.w; C = dd.C; }   // orbitals of the converged Fock matrix
  log(`SCF converged in ${iter} iterations: E(HF) = ${E.toFixed(8)} Eh`);

  // --- CIS: transform the integrals we need, build the matrix, find the lowest roots ---
  progress('Excited states', 0, 'Transforming integrals to molecular orbitals');
  const ncore = input.frozenCore ? Math.min(coreCount(atoms), nocc - 1) : 0, no = nocc - ncore;   // frozen core: the inner-shell orbitals are left out of the excitations
  const Cocc = new Float64Array(nbf * no), Cvir = new Float64Array(nbf * nvir);
  for (let i = 0; i < nbf; i++) { for (let k = 0; k < no; k++) Cocc[i * no + k] = C[i * nbf + ncore + k]; for (let k = 0; k < nvir; k++) Cvir[i * nvir + k] = C[i * nbf + nocc + k]; }
  const nov = no * nvir, M = new Float64Array(nbf * nbf), tmp = new Float64Array(no * nbf);
  const Yov = new Float64Array(np * nov), Zoo = new Float64Array(np * no * no);
  const CoccT = transpose(Cocc, nbf, no);
  for (let L = 0; L < np; L++) {
    // the matrix (mu nu | L) over all mu, nu
    for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) { const v = eri[L >= (i * (i + 1) / 2 + j) ? L * (L + 1) / 2 + (i * (i + 1) / 2 + j) : (i * (i + 1) / 2 + j) * ((i * (i + 1) / 2 + j) + 1) / 2 + L]; M[i * nbf + j] = M[j * nbf + i] = v; }
    for (let i = 0; i < no; i++) for (let m = 0; m < nbf; m++) { let s = 0; for (let n = 0; n < nbf; n++) s += CoccT[i * nbf + n] * M[n * nbf + m]; tmp[i * nbf + m] = s; }
    for (let i = 0; i < no; i++) { for (let a = 0; a < nvir; a++) { let s = 0; for (let m = 0; m < nbf; m++) s += tmp[i * nbf + m] * Cvir[m * nvir + a]; Yov[L * nov + i * nvir + a] = s; } for (let j = 0; j < no; j++) { let s = 0; for (let m = 0; m < nbf; m++) s += tmp[i * nbf + m] * Cocc[m * no + j]; Zoo[L * no * no + i * no + j] = s; } }
    if ((L & 255) === 0) { progress('Excited states', 0.4 * L / np, 'Transforming integrals (1/2)'); if (cancelled()) throw new Error('Cancelled'); }
  }
  // A[ia,jb] = delta (e_a - e_i) + 2 (ia|jb) - (ij|ab)
  const A = new Float64Array(nov * nov), W = new Float64Array(nbf * nbf), t2 = new Float64Array(no * nbf);
  const fillW = (src, off, stride) => { for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) W[i * nbf + j] = W[j * nbf + i] = src[(i * (i + 1) / 2 + j) * stride + off]; };
  for (let ia = 0; ia < nov; ia++) {   // (ia|jb)
    fillW(Yov, ia, nov);
    for (let j = 0; j < no; j++) for (let m = 0; m < nbf; m++) { let s = 0; for (let n = 0; n < nbf; n++) s += Cocc[n * no + j] * W[n * nbf + m]; t2[j * nbf + m] = s; }
    for (let j = 0; j < no; j++) for (let b = 0; b < nvir; b++) { let s = 0; for (let m = 0; m < nbf; m++) s += t2[j * nbf + m] * Cvir[m * nvir + b]; A[ia * nov + j * nvir + b] += 2 * s; }
    if ((ia & 63) === 0) { progress('Excited states', 0.4 + 0.3 * ia / nov, 'Transforming integrals (2/2)'); if (cancelled()) throw new Error('Cancelled'); }
  }
  const t3 = new Float64Array(nvir * nbf);
  for (let ij = 0; ij < no * no; ij++) {   // (ij|ab)
    fillW(Zoo, ij, no * no); const i = Math.floor(ij / no), j = ij % no;
    for (let a = 0; a < nvir; a++) for (let m = 0; m < nbf; m++) { let s = 0; for (let n = 0; n < nbf; n++) s += Cvir[n * nvir + a] * W[n * nbf + m]; t3[a * nbf + m] = s; }
    for (let a = 0; a < nvir; a++) for (let b = 0; b < nvir; b++) { let s = 0; for (let m = 0; m < nbf; m++) s += t3[a * nbf + m] * Cvir[m * nvir + b]; A[(i * nvir + a) * nov + j * nvir + b] -= s; }
  }
  for (let i = 0; i < no; i++) for (let a = 0; a < nvir; a++) A[(i * nvir + a) * nov + i * nvir + a] += eps[nocc + a] - eps[ncore + i];
  progress('Excited states', 0.75, 'Solving for the excited states');
  const k = Math.min(nroots, nov), sol = nov <= 400 ? denseLowest(A, nov, k) : davidson(A, nov, k, cancelled);
  // transition dipoles between the occupied and virtual orbitals, in the molecular-orbital basis
  const dip = one.D.map(Dm => { const o = new Float64Array(nov), tm = matmul(CoccT, Dm, no, nbf, nbf); for (let i = 0; i < no; i++) for (let a = 0; a < nvir; a++) { let s = 0; for (let m = 0; m < nbf; m++) s += tm[i * nbf + m] * Cvir[m * nvir + a]; o[i * nvir + a] = s; } return o; });
  const states = [];
  for (let n = 0; n < k; n++) {
    const w = sol.w[n], x = sol.V[n]; let nrm = 0; for (let i = 0; i < nov; i++) nrm += x[i] * x[i]; nrm = Math.sqrt(nrm);
    const mu = dip.map(d => { let s = 0; for (let i = 0; i < nov; i++) s += d[i] * x[i] / nrm; return Math.SQRT2 * s; });   // singlet transition dipole
    const f = (2 / 3) * w * (mu[0] * mu[0] + mu[1] * mu[1] + mu[2] * mu[2]), trans = [];
    for (let i = 0; i < nov; i++) { const wt = (x[i] / nrm) ** 2; if (wt > 0.04) trans.push({ from: ncore + Math.floor(i / nvir), to: nocc + (i % nvir), w: wt, sign: Math.sign(x[i]) }); }
    trans.sort((a, b) => b.w - a.w);
    states.push({ n: n + 1, omega: w, eV: w * HARTREE_EV, nm: 1239.841984 / (w * HARTREE_EV), f, mu, trans: trans.slice(0, 5) });
  }
  progress('Done', 1, 'Finished');
  log(`Finished in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { nbf, nelec, nocc, nvir, ncore, basis: basisName, enuc, energy: E, iterations: iter, orbitalEnergies: Array.from(eps), states, seconds: (Date.now() - t0) / 1000 };
}

function coreCount(atoms) { return atoms.reduce((t, a) => t + (a.Z <= 2 ? 0 : a.Z <= 10 ? 1 : 5), 0); }   // inner-shell orbitals: 1s for Li-Ne, 1s2s2p for Na-Ar

// Open-shell molecules with one unpaired electron (radical cations, for example): unrestricted Hartree-Fock, then unrestricted CIS
// (the same Tamm-Dancoff idea, with alpha and beta excitations). The inner-shell orbitals are frozen unless input.frozenCore === false.
function runOpen(c) {
  const { atoms, nbf, nA, nB, eri, one, enuc, basisName, nroots, input, progress, log, cancelled, t0, np, nelec } = c;
  const { S, T, V } = one, H = new Float64Array(nbf * nbf); for (let i = 0; i < H.length; i++) H[i] = T[i] + V[i];
  const eS = eigSym(S, nbf); if (eS.w[0] < 1e-8) throw new Error('The basis functions are almost linearly dependent (is the geometry sensible, with no atoms on top of each other?).');
  const X = new Float64Array(nbf * nbf);
  for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) { let s = 0; for (let k = 0; k < nbf; k++) s += eS.V[i * nbf + k] * eS.V[j * nbf + k] / Math.sqrt(eS.w[k]); X[i * nbf + j] = s; }
  const XT = transpose(X, nbf, nbf), nn = nbf * nbf;
  const diag = F => { const Fp = matmul(XT, matmul(F, X, nbf, nbf, nbf), nbf, nbf, nbf), e = eigSym(Fp, nbf); return { w: e.w, C: matmul(X, e.V, nbf, nbf, nbf) }; };
  const dens = (C, n) => { const P = new Float64Array(nn); for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < n; k++) s += C[i * nbf + k] * C[j * nbf + k]; P[i * nbf + j] = P[j * nbf + i] = s; } return P; };
  const jk3 = (Pt, Pa, Pb) => {   // Coulomb matrix from the total density, exchange matrices from each spin density (same bookkeeping as the closed-shell code)
    const J = new Float64Array(nn), Ka = new Float64Array(nn), Kb = new Float64Array(nn); let idx = 0;
    for (let a = 0; a < nbf; a++) for (let b = 0; b <= a; b++) {
      const pab = a * (a + 1) / 2 + b;
      for (let c2 = 0; c2 <= a; c2++) for (let d = 0, dm = (c2 === a ? b : c2); d <= dm; d++) {
        const x0 = eri[idx++]; if (x0 === 0) continue; const pcd = c2 * (c2 + 1) / 2 + d; let x = x0; if (a === b) x *= 0.5; if (c2 === d) x *= 0.5; if (pab === pcd) x *= 0.5;
        const ab = a * nbf + b, ba = b * nbf + a, cd = c2 * nbf + d, dc = d * nbf + c2, bd = b * nbf + d, ad = a * nbf + d, bc = b * nbf + c2, ac = a * nbf + c2, db = d * nbf + b, ca = c2 * nbf + a, cb = c2 * nbf + b, da = d * nbf + a;
        const jc = x * (Pt[cd] + Pt[dc]), jab = x * (Pt[ab] + Pt[ba]); J[ab] += jc; J[ba] += jc; J[cd] += jab; J[dc] += jab;
        for (const [K, P] of [[Ka, Pa], [Kb, Pb]]) {
          K[a * nbf + c2] += x * P[bd]; K[b * nbf + c2] += x * P[ad]; K[a * nbf + d] += x * P[bc]; K[b * nbf + d] += x * P[ac];
          K[ca] += x * P[db]; K[d * nbf + a] += x * P[cb]; K[cb] += x * P[da]; K[db] += x * P[ca];
        }
      }
    }
    return { J, Ka, Kb };
  };
  let F0 = new Float64Array(nn); for (let i = 0; i < nbf; i++) for (let j = 0; j < nbf; j++) F0[i * nbf + j] = i === j ? H[i * nbf + i] : 0.875 * S[i * nbf + j] * (H[i * nbf + i] + H[j * nbf + j]);
  let g = diag(F0), Ca = g.C, Cb = g.C, ea = g.w, eb = g.w, Pa = dens(Ca, nA), Pb = dens(Cb, nA), Eold = 0, E = 0, converged = false, iter = 0, Fa, Fb, nBcur = nA;   // phase 1: the neutral closed-shell molecule (equal numbers of alpha and beta electrons); phase 2 then removes one beta electron
  const dF = [], dE = [];
  for (iter = 1; iter <= 200; iter++) {
    const Pt = new Float64Array(nn); for (let i = 0; i < nn; i++) Pt[i] = Pa[i] + Pb[i];
    const { J, Ka, Kb } = jk3(Pt, Pa, Pb); Fa = new Float64Array(nn); Fb = new Float64Array(nn);
    for (let i = 0; i < nn; i++) { Fa[i] = H[i] + J[i] - Ka[i]; Fb[i] = H[i] + J[i] - Kb[i]; }
    E = enuc; for (let i = 0; i < nn; i++) E += 0.5 * (Pt[i] * H[i] + Pa[i] * Fa[i] + Pb[i] * Fb[i]);
    const errOf = (F, P) => { const FPS = matmul(F, matmul(P, S, nbf, nbf, nbf), nbf, nbf, nbf), e = new Float64Array(nn), SPF = transpose(FPS, nbf, nbf); for (let i = 0; i < nn; i++) e[i] = FPS[i] - SPF[i]; return matmul(XT, matmul(e, X, nbf, nbf, nbf), nbf, nbf, nbf); };
    const ea1 = errOf(Fa, Pa), eb1 = errOf(Fb, Pb), err = new Float64Array(2 * nn); err.set(ea1); err.set(eb1, nn); let rms = 0; for (let i = 0; i < err.length; i++) rms += err[i] * err[i]; rms = Math.sqrt(rms / err.length);
    progress('SCF', Math.min(0.99, iter / 40), `SCF iteration ${iter}: E = ${E.toFixed(8)} Eh`); log(`  UHF ${iter}: E = ${E.toFixed(9)}  rms error ${rms.toExponential(1)}`);
    if (nBcur !== nB && rms < 1e-4 && Math.abs(E - Eold) < 1e-7) { nBcur = nB; Pb = dens(Cb, nBcur); dF.length = 0; dE.length = 0; Eold = 0; log('  closed-shell start converged; removing one beta electron'); continue; }
    if (nBcur === nB && Math.abs(E - Eold) < 1e-9 && rms < 1e-7) { converged = true; break; }
    Eold = E; const FF = new Float64Array(2 * nn); FF.set(Fa); FF.set(Fb, nn); dF.push(FF); dE.push(err); if (dF.length > 8) { dF.shift(); dE.shift(); }
    let Fuse = FF;
    if (dF.length >= 2) {
      const m = dF.length, B = new Float64Array((m + 1) * (m + 1)), rhs = new Float64Array(m + 1); rhs[m] = -1;
      for (let i = 0; i < m; i++) { for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < dE[i].length; k++) s += dE[i][k] * dE[j][k]; B[i * (m + 1) + j] = B[j * (m + 1) + i] = s; } B[i * (m + 1) + m] = B[m * (m + 1) + i] = -1; }
      const sol = solveLinear(B, rhs, m + 1); if (sol) { Fuse = new Float64Array(2 * nn); for (let i = 0; i < m; i++) for (let k = 0; k < Fuse.length; k++) Fuse[k] += sol[i] * dF[i][k]; }
    }
    const da = diag(Fuse.subarray(0, nn)), db = diag(Fuse.subarray(nn)); Ca = da.C; Cb = db.C; ea = da.w; eb = db.w;
    const Pan = dens(Ca, nA), Pbn = dens(Cb, nBcur);
    if (iter < 3) { for (let i = 0; i < nn; i++) { Pa[i] = 0.5 * Pa[i] + 0.5 * Pan[i]; Pb[i] = 0.5 * Pb[i] + 0.5 * Pbn[i]; } } else { Pa = Pan; Pb = Pbn; }
    if (cancelled()) throw new Error('Cancelled');
  }
  if (!converged) throw new Error('The open-shell (UHF) calculation did not converge. Try a smaller basis set or check the geometry and charge.');
  { const da = diag(Fa), db = diag(Fb); Ca = da.C; Cb = db.C; ea = da.w; eb = db.w; }
  // spin contamination: <S^2> should be 0.75 for a clean doublet
  const SCb = matmul(S, Cb, nbf, nbf, nbf); let ovl = 0; for (let i = 0; i < nA; i++) for (let j = 0; j < nB; j++) { let t = 0; for (let m = 0; m < nbf; m++) t += Ca[m * nbf + i] * SCb[m * nbf + j]; ovl += t * t; }
  const sz = (nA - nB) / 2, s2 = sz * (sz + 1) + nB - ovl;
  log(`UHF converged in ${iter} iterations: E = ${E.toFixed(8)} Eh, <S^2> = ${s2.toFixed(3)} (0.750 would be a pure doublet)`);

  // --- unrestricted CIS ---
  progress('Excited states', 0, 'Transforming integrals to molecular orbitals');
  const ncore = input.frozenCore === false ? 0 : coreCount(atoms);
  const sp = [[nA, Ca, ea], [nB, Cb, eb]].map(([n, C, eps]) => {
    const nc = Math.min(ncore, Math.max(0, n - 1)), o = n - nc, v = nbf - n, Co = new Float64Array(nbf * o), Cv = new Float64Array(nbf * v);
    for (let i = 0; i < nbf; i++) { for (let k = 0; k < o; k++) Co[i * o + k] = C[i * nbf + nc + k]; for (let k = 0; k < v; k++) Cv[i * v + k] = C[i * nbf + n + k]; }
    return { n, nc, o, v, ov: o * v, Co, Cv, eps, CoT: transpose(Co, nbf, o) };
  });
  const N = sp[0].ov + sp[1].ov; if (N < 1) throw new Error('There are no excitations to compute.'); sp[0].off = 0; sp[1].off = sp[0].ov;
  const Mx = new Float64Array(nn);
  for (const s of sp) { s.Y = new Float64Array(np * s.ov); s.Z = new Float64Array(np * s.o * s.o); }
  for (let L = 0; L < np; L++) {
    for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) { const pij = i * (i + 1) / 2 + j, v = eri[L >= pij ? L * (L + 1) / 2 + pij : pij * (pij + 1) / 2 + L]; Mx[i * nbf + j] = Mx[j * nbf + i] = v; }
    for (const s of sp) { if (!s.o) continue; const tmp = new Float64Array(s.o * nbf);
      for (let i = 0; i < s.o; i++) for (let m = 0; m < nbf; m++) { let q = 0; for (let n2 = 0; n2 < nbf; n2++) q += s.CoT[i * nbf + n2] * Mx[n2 * nbf + m]; tmp[i * nbf + m] = q; }
      for (let i = 0; i < s.o; i++) { for (let a = 0; a < s.v; a++) { let q = 0; for (let m = 0; m < nbf; m++) q += tmp[i * nbf + m] * s.Cv[m * s.v + a]; s.Y[L * s.ov + i * s.v + a] = q; } for (let j = 0; j < s.o; j++) { let q = 0; for (let m = 0; m < nbf; m++) q += tmp[i * nbf + m] * s.Co[m * s.o + j]; s.Z[L * s.o * s.o + i * s.o + j] = q; } } }
    if ((L & 255) === 0) { progress('Excited states', 0.4 * L / np, 'Transforming integrals (1/2)'); if (cancelled()) throw new Error('Cancelled'); }
  }
  // A[(s,ia),(t,jb)] = delta (e_a - e_i) + (ia|jb) - delta_st (ij|ab)
  const A = new Float64Array(N * N), W = new Float64Array(nn);
  const fillW = (src, off, stride) => { for (let i = 0; i < nbf; i++) for (let j = 0; j <= i; j++) W[i * nbf + j] = W[j * nbf + i] = src[(i * (i + 1) / 2 + j) * stride + off]; };
  for (const s of sp) for (let ia = 0; ia < s.ov; ia++) {
    fillW(s.Y, ia, s.ov);
    for (const t of sp) { if (!t.o) continue; const t2 = new Float64Array(t.o * nbf);
      for (let j = 0; j < t.o; j++) for (let m = 0; m < nbf; m++) { let q = 0; for (let n2 = 0; n2 < nbf; n2++) q += t.Co[n2 * t.o + j] * W[n2 * nbf + m]; t2[j * nbf + m] = q; }
      for (let j = 0; j < t.o; j++) for (let b = 0; b < t.v; b++) { let q = 0; for (let m = 0; m < nbf; m++) q += t2[j * nbf + m] * t.Cv[m * t.v + b]; A[(s.off + ia) * N + t.off + j * t.v + b] += q; } }
    if ((ia & 63) === 0) { progress('Excited states', 0.4 + 0.3 * (s.off + ia) / N, 'Transforming integrals (2/2)'); if (cancelled()) throw new Error('Cancelled'); }
  }
  for (const s of sp) { if (!s.o) continue; const t3 = new Float64Array(s.v * nbf);
    for (let ij = 0; ij < s.o * s.o; ij++) { fillW(s.Z, ij, s.o * s.o); const i = Math.floor(ij / s.o), j = ij % s.o;
      for (let a = 0; a < s.v; a++) for (let m = 0; m < nbf; m++) { let q = 0; for (let n2 = 0; n2 < nbf; n2++) q += s.Cv[n2 * s.v + a] * W[n2 * nbf + m]; t3[a * nbf + m] = q; }
      for (let a = 0; a < s.v; a++) for (let b = 0; b < s.v; b++) { let q = 0; for (let m = 0; m < nbf; m++) q += t3[a * nbf + m] * s.Cv[m * s.v + b]; A[(s.off + i * s.v + a) * N + s.off + j * s.v + b] -= q; } } }
  for (const s of sp) for (let i = 0; i < s.o; i++) for (let a = 0; a < s.v; a++) A[(s.off + i * s.v + a) * N + s.off + i * s.v + a] += s.eps[s.n + a] - s.eps[s.nc + i];
  progress('Excited states', 0.75, 'Solving for the excited states');
  const k = Math.min(nroots, N), sol = N <= 400 ? denseLowest(A, N, k) : davidson(A, N, k, cancelled);
  const dip = one.D.map(Dm => { const o = new Float64Array(N); for (const s of sp) { if (!s.o) continue; const tm = matmul(s.CoT, Dm, s.o, nbf, nbf); for (let i = 0; i < s.o; i++) for (let a = 0; a < s.v; a++) { let q = 0; for (let m = 0; m < nbf; m++) q += tm[i * nbf + m] * s.Cv[m * s.v + a]; o[s.off + i * s.v + a] = q; } } return o; });
  const states = [];
  for (let n = 0; n < k; n++) {
    const w = sol.w[n], x = sol.V[n]; let nrm = 0; for (let i = 0; i < N; i++) nrm += x[i] * x[i]; nrm = Math.sqrt(nrm);
    const mu = dip.map(d => { let q = 0; for (let i = 0; i < N; i++) q += d[i] * x[i] / nrm; return q; });
    const f = (2 / 3) * w * (mu[0] * mu[0] + mu[1] * mu[1] + mu[2] * mu[2]), trans = [];
    for (let i = 0; i < N; i++) { const wt = (x[i] / nrm) ** 2; if (wt > 0.04) { const s = i < sp[0].ov ? sp[0] : sp[1], r = i - s.off; trans.push({ from: s.nc + Math.floor(r / s.v), to: s.n + (r % s.v), w: wt, sign: Math.sign(x[i]), spin: s === sp[0] ? 'α' : 'β', nocc: s.n }); } }
    trans.sort((p, q) => q.w - p.w);
    states.push({ n: n + 1, omega: w, eV: w * HARTREE_EV, nm: 1239.841984 / (w * HARTREE_EV), f, mu, trans: trans.slice(0, 5) });
  }
  progress('Done', 1, 'Finished'); log(`Finished in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { open: true, nbf, nelec, nocc: nA, noccB: nB, nvir: nbf - nA, ncore, s2, basis: basisName, enuc, energy: E, iterations: iter, orbitalEnergies: Array.from(ea), states, seconds: (Date.now() - t0) / 1000 };
}

function solveLinear(A, b, n) {   // Gaussian elimination with pivoting; null if singular
  const M = new Float64Array(n * (n + 1)); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * (n + 1) + j] = A[i * n + j]; M[i * (n + 1) + n] = b[i]; }
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r * (n + 1) + c]) > Math.abs(M[p * (n + 1) + c])) p = r;
    if (Math.abs(M[p * (n + 1) + c]) < 1e-14) return null;
    if (p !== c) for (let j = 0; j <= n; j++) { const t = M[c * (n + 1) + j]; M[c * (n + 1) + j] = M[p * (n + 1) + j]; M[p * (n + 1) + j] = t; }
    for (let r = c + 1; r < n; r++) { const f = M[r * (n + 1) + c] / M[c * (n + 1) + c]; for (let j = c; j <= n; j++) M[r * (n + 1) + j] -= f * M[c * (n + 1) + j]; }
  }
  const x = new Float64Array(n); for (let r = n - 1; r >= 0; r--) { let s = M[r * (n + 1) + n]; for (let j = r + 1; j < n; j++) s -= M[r * (n + 1) + j] * x[j]; x[r] = s / M[r * (n + 1) + r]; }
  return x;
}
function denseLowest(A, n, k) { const e = eigSym(A, n), V = []; for (let j = 0; j < k; j++) { const v = new Float64Array(n); for (let i = 0; i < n; i++) v[i] = e.V[i * n + j]; V.push(v); } return { w: e.w.slice(0, k), V }; }
function davidson(A, n, k, cancelled) {   // lowest k eigenpairs of a large symmetric matrix
  const diag = new Float64Array(n); for (let i = 0; i < n; i++) diag[i] = A[i * n + i];
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => diag[a] - diag[b]);
  let basis = [], Ab = []; const maxSub = Math.min(n, Math.max(12 * k, 60));
  const add = v => {   // orthogonalise (twice, for safety) and append
    for (let pass = 0; pass < 2; pass++) for (const b of basis) { let d = 0; for (let i = 0; i < n; i++) d += b[i] * v[i]; for (let i = 0; i < n; i++) v[i] -= d * b[i]; }
    let nr = 0; for (let i = 0; i < n; i++) nr += v[i] * v[i]; nr = Math.sqrt(nr); if (nr < 1e-8) return false;
    for (let i = 0; i < n; i++) v[i] /= nr; basis.push(v); const av = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; const row = i * n; for (let j = 0; j < n; j++) s += A[row + j] * v[j]; av[i] = s; } Ab.push(av); return true;
  };
  for (let i = 0; i < Math.min(n, 2 * k + 2); i++) { const v = new Float64Array(n); v[order[i]] = 1; add(v); }
  let w = null, X = null;
  for (let it = 0; it < 200; it++) {
    const m = basis.length, G = new Float64Array(m * m);
    for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) { let s = 0; for (let t = 0; t < n; t++) s += basis[i][t] * Ab[j][t]; G[i * m + j] = G[j * m + i] = s; }
    const e = eigSym(G, m); w = e.w.slice(0, k); X = [];
    const newv = []; let maxres = 0;
    for (let r = 0; r < k; r++) {
      const x = new Float64Array(n), ax = new Float64Array(n);
      for (let j = 0; j < m; j++) { const c = e.V[j * m + r]; for (let t = 0; t < n; t++) { x[t] += c * basis[j][t]; ax[t] += c * Ab[j][t]; } }
      X.push(x); const res = new Float64Array(n); let rn = 0; for (let t = 0; t < n; t++) { res[t] = ax[t] - w[r] * x[t]; rn += res[t] * res[t]; } rn = Math.sqrt(rn); maxres = Math.max(maxres, rn);
      if (rn > 1e-6) { for (let t = 0; t < n; t++) { const d = w[r] - diag[t]; res[t] /= Math.abs(d) > 1e-4 ? d : (d < 0 ? -1e-4 : 1e-4); } newv.push(res); }
    }
    if (maxres < 1e-6 || it === 199) break;
    if (basis.length + newv.length > maxSub) { basis = []; Ab = []; X.forEach(x => add(Float64Array.from(x))); }   // restart from the current best vectors
    let added = 0; for (const v of newv) if (add(v)) added++;
    if (!added) break;
    if (cancelled && cancelled()) throw new Error('Cancelled');
  }
  return { w: Float64Array.from(w), V: X };
}

// ------------------------------------------------------------------------------------------------------------------------
// Web Worker entry: { type: 'run', ...input } in, { type: 'progress' | 'log' | 'result' | 'error' } out
// ------------------------------------------------------------------------------------------------------------------------
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined' && typeof process === 'undefined') {
  self.onmessage = e => {
    if (!e.data || e.data.type !== 'run') return;
    try {
      const res = runCalculation(e.data, { progress: (stage, frac, msg) => self.postMessage({ type: 'progress', stage, frac, msg }), log: msg => self.postMessage({ type: 'log', msg }) });
      self.postMessage({ type: 'result', result: res });
    } catch (err) { self.postMessage({ type: 'error', message: err.message || String(err) }); }
  };
}
if (typeof module !== 'undefined') module.exports = { runCalculation, eigSym, buildBasis, SYMBOLS, Z_OF, BOHR, HARTREE_EV };
