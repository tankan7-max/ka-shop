#!/usr/bin/env node
// Checks the molecule editor (qchem-edit.js) and the colour calculation (qchem-colour.js). Run: node tools/check-qchem-edit.js
const E = require('../qchem-edit.js'), C = require('../qchem-colour.js');
const { readFileSync } = require('fs');
const EX = new Function(readFileSync(__dirname + '/../qchem-examples.js', 'utf8') + '; return QCHEM_EXAMPLES;')();
let bad = 0; const t = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, extra); };
const d = (m, i, j) => Math.hypot(m.atoms[i].x - m.atoms[j].x, m.atoms[i].y - m.atoms[j].y, m.atoms[i].z - m.atoms[j].z);
const ang = (m, a, b, c) => { const u = [m.atoms[a].x - m.atoms[b].x, m.atoms[a].y - m.atoms[b].y, m.atoms[a].z - m.atoms[b].z], v = [m.atoms[c].x - m.atoms[b].x, m.atoms[c].y - m.atoms[b].y, m.atoms[c].z - m.atoms[b].z]; return Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / Math.hypot(...u) / Math.hypot(...v)) * 180 / Math.PI; };
const count = (m, s) => m.atoms.filter(a => a.sym === s).length;
const dih = (m, a, b, c, e) => { const p = i => [m.atoms[i].x, m.atoms[i].y, m.atoms[i].z], s = (x, y) => x.map((v, k) => v - y[k]), cr = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], dt = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const b1 = s(p(b), p(a)), b2 = s(p(c), p(b)), b3 = s(p(e), p(c)), n1 = cr(b1, b2), n2 = cr(b2, b3); return Math.atan2(dt(cr(n1, n2), b2) / Math.hypot(...b2), dt(n1, n2)) * 180 / Math.PI; };

// methane from nothing
let r = E.addAtom({ atoms: [], bonds: [] }, null, 'C'), m = r.model;
t('methane built from one C', m.atoms.length === 5 && count(m, 'H') === 4, `${m.atoms.length} atoms`);
t('methane geometry', Math.abs(d(m, 0, 1) - 1.07) < 0.05 && Math.abs(ang(m, 1, 0, 2) - 109.5) < 4, `C-H ${d(m, 0, 1).toFixed(3)} HCH ${ang(m, 1, 0, 2).toFixed(1)}`);
// ethane by substituting an H, then ethylene by raising the bond order
r = E.addAtom(m, 0, 'C'); m = r.model; t('ethane: 8 atoms, C-C ~1.52', m.atoms.length === 8 && Math.abs(d(m, 0, r.sel[0]) - 1.52) < 0.05, `${m.atoms.length} atoms, C-C ${d(m, 0, r.sel[0]).toFixed(3)}`);
let c2 = r.sel[0]; r = E.cycleBond(m, 0, c2); m = r.model; c2 = r.sel[1];
const hs = i => E.adj(m)[i].filter(x => m.atoms[x.j].sym === 'H').map(x => x.j);
t('ethylene: 6 atoms, C=C ~1.33', m.atoms.length === 6 && Math.abs(d(m, 0, c2) - 1.33) < 0.04, `${m.atoms.length} atoms, C=C ${d(m, 0, c2).toFixed(3)}`);
const [h1, h2] = hs(0), [h3, h4] = hs(c2), dd = Math.abs(dih(m, h1, 0, c2, h3)), dd2 = Math.abs(dih(m, h1, 0, c2, h4));
t('ethylene is flat', Math.min(dd, 180 - dd) < 5 && Math.min(dd2, 180 - dd2) < 5 && Math.abs(ang(m, h1, 0, h2) - 117) < 8, `dihedrals ${dd.toFixed(1)} ${dd2.toFixed(1)}, HCH ${ang(m, h1, 0, h2).toFixed(1)}`);
r = E.cycleBond(m, 0, c2); m = r.model; c2 = r.sel[1]; t('triple bond gives acetylene (4 atoms, linear)', m.atoms.length === 4 && ang(m, 1, 0, c2) > 170, `${m.atoms.length} atoms, angle ${ang(m, 1, 0, c2).toFixed(1)}`);
// benzene -> pyridine by changing one carbon to nitrogen
const bz = E.perceive(EX.find(e => e.name === 'Benzene').atoms.map(a => ({ sym: a[0], x: a[1], y: a[2], z: a[3] })));
t('benzene perceived as aromatic', bz.bonds.filter(b => b.o === 1.5).length === 6);
r = E.setElement(bz, 0, 'N'); m = r.model; const nb = E.adj(m)[r.sel[0]];
t('benzene C->N is pyridine: 5 H, ring C-N ~1.34', count(m, 'H') === 5 && count(m, 'N') === 1 && nb.length === 2 && Math.abs(d(m, r.sel[0], nb[0].j) - 1.345) < 0.05, `H ${count(m, 'H')}, C-N ${d(m, r.sel[0], nb[0].j).toFixed(3)}`);
// water-like: H -> O makes OH on methane (methanol)
r = E.addAtom(E.addAtom({ atoms: [], bonds: [] }, null, 'C').model, 0, 'O'); m = r.model; t('CH3-OH from methane + O', count(m, 'H') === 4 && count(m, 'O') === 1, `H ${count(m, 'H')}`);
const co = m.atoms.findIndex(a => a.sym === 'O'); t('methanol C-O ~1.42, COH ~109', Math.abs(d(m, 0, co) - 1.42) < 0.05 && Math.abs(ang(m, 0, co, E.adj(m)[co].find(x => m.atoms[x.j].sym === 'H').j) - 104.5) < 6, `C-O ${d(m, 0, co).toFixed(3)}`);
// delete the oxygen with its H: back to methane
r = E.deleteAtoms(m, [co]); m = r.model; t('delete OH gives methane again', m.atoms.length === 5 && count(m, 'H') === 4, `${m.atoms.length} atoms`);
// fix a bad edit: remove an H, then ask for hydrogens
const noh = E.deleteAtoms({ ...m, atoms: m.atoms, bonds: m.bonds }, [1]); r = E.fixHydrogens(noh.model, null); t('fix hydrogens restores CH4', count(r.model, 'H') === 4);
// errors
let err = ''; try { E.addAtom(m, 1, 'C'); } catch (e) { err = e.message; } t('attaching to an H is refused', /hydrogen/i.test(err));
// colours
const band = (nm, w, eps) => l => eps * Math.exp(-0.5 * ((l - nm) / w) ** 2);
const col = (nm, w) => C.appearance(band(nm, w, 2e4), null, 1);
const cases = [['no visible absorption', C.appearance(() => 0, null, 1), /colourless/], ['absorbs 450 nm (blue) -> yellow/orange', col(450, 25), /yellow|orange/], ['absorbs 520 nm (green) -> magenta/pink/violet/red', col(520, 25), /magenta|pink|violet|red/], ['absorbs 590 nm (orange) -> blue/cyan', col(590, 25), /blue|cyan/], ['absorbs 680 nm (red) -> cyan/blue/green', col(680, 25), /cyan|blue|green/]];
for (const [n, a, re] of cases) t('colour: ' + n, re.test(a.name), `${a.name} ${a.hex}`);
t('colourless is white', C.appearance(() => 0, null, 1).hex === '#ffffff', C.appearance(() => 0, null, 1).hex);
t('stronger dilution is paler', C.appearance(band(450, 25, 2e4), 1e-6, 1).Lab[0] > C.appearance(band(450, 25, 2e4), 1e-4, 1).Lab[0]);
process.exit(bad ? 1 : 0);
