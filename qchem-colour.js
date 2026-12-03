// Appearance colour from an absorption spectrum, for quantum.html.
// The light that gets through a layer of the compound (transmittance T = 10^-A, A = epsilon * concentration * path length), seen under
// daylight-like white light, is turned into a colour with the CIE 1931 colour-matching functions (the Wyman, Sloan and Shirley 2013
// analytic fit) and shown in sRGB. White is calibrated so that "nothing absorbed" comes out exactly white.
'use strict';
const QColour = (() => {
  const g = (l, mu, s1, s2) => { const t = (l - mu) / (l < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
  const cmf = l => [1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2),
    0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1), 1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8)];
  const planck = (l, T) => { const x = l * 1e-9; return 1 / (Math.pow(x, 5) * (Math.exp(1.4388e-2 / (x * T)) - 1)); };
  const D65 = [0.95047, 1, 1.08883], LAM = []; for (let l = 380; l <= 780; l += 5) LAM.push(l);
  const CMF = LAM.map(cmf), ILL = LAM.map(l => planck(l, 6504));
  const white = (() => { const w = [0, 0, 0]; LAM.forEach((_, k) => { for (let c = 0; c < 3; c++) w[c] += ILL[k] * CMF[k][c]; }); return w; })();

  function toRGB(XYZ) {
    const [X, Y, Z] = XYZ, lin = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
    return lin.map(v => { v = Math.min(1, Math.max(0, v)); v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(v * 255); });
  }
  function toLab(XYZ) { const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116, fx = f(XYZ[0] / D65[0]), fy = f(XYZ[1] / D65[1]), fz = f(XYZ[2] / D65[2]); return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]; }

  function name(Lab) {
    const [L, a, b] = Lab, C = Math.hypot(a, b); let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360;
    if (L < 12) return 'black';
    if (C < 4) return L > 90 ? 'colourless' : L > 60 ? 'grey' : 'dark grey';
    const base = h < 25 ? 'pink' : h < 55 ? 'red' : h < 85 ? 'orange' : h < 110 ? 'yellow' : h < 135 ? 'yellow-green' : h < 180 ? 'green' : h < 230 ? 'cyan' : h < 285 ? 'blue' : h < 320 ? 'violet' : 'magenta';
    const mod = C < 18 && L > 75 ? 'very pale ' : C < 35 && L > 70 ? 'pale ' : L < 45 ? 'dark ' : C > 70 ? 'vivid ' : '';
    return mod + base;
  }
  // the colour of a wavelength of light (used to say "absorbs blue light")
  const lightName = l => l < 380 ? 'ultraviolet' : l < 450 ? 'violet' : l < 495 ? 'blue' : l < 520 ? 'cyan' : l < 565 ? 'green' : l < 590 ? 'yellow' : l < 625 ? 'orange' : l < 780 ? 'red' : 'infrared';

  // epsAt(nm) gives the molar absorption coefficient (M^-1 cm^-1). Returns the colour of the transmitted light.
  // If conc is null, the concentration is chosen so the strongest visible absorbance is 1 (a sensible dilution for a dye), capped at 1 M.
  function appearance(epsAt, conc, path) {
    const eps = LAM.map(epsAt), emax = Math.max(...eps), kmax = eps.indexOf(emax);
    const auto = conc == null; if (auto) conc = Math.min(1, emax > 1e-9 ? 1 / (emax * path) : 1);
    const XYZ = [0, 0, 0];
    LAM.forEach((_, k) => { const T = Math.pow(10, -eps[k] * conc * path); for (let c = 0; c < 3; c++) XYZ[c] += ILL[k] * T * CMF[k][c]; });
    const out = XYZ.map((v, c) => v / white[c] * D65[c]), rgb = toRGB(out), Lab = toLab(out);
    return { rgb, hex: '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join(''), Lab, name: name(Lab), conc, auto, absorbMax: emax, absorbNm: LAM[kmax], absorbs: emax * conc * path > 0.02 ? lightName(LAM[kmax]) : null };
  }
  return { appearance, lightName, LAM };
})();
if (typeof module !== 'undefined') module.exports = QColour;
