#!/usr/bin/env node
// Re-runs a few molecules through qchem-engine.js and compares with reference numbers computed by PySCF 2.15
// (RHF, then TDA, same basis with cartesian d functions, geometry from qchem-examples.js). Run: node tools/check-qchem.js
const { runCalculation } = require('../qchem-engine.js');
const { readFileSync } = require('fs');
const EX = new Function(readFileSync(__dirname + '/../qchem-examples.js', 'utf8') + '; return QCHEM_EXAMPLES;')();
const geo = n => EX.find(e => e.name === n).atoms.map(a => ({ sym: a[0], x: a[1], y: a[2], z: a[3] }));
// reference: [molecule, basis, HF energy (Eh), first bright state eV, its f]  (water: first state)
const water = [{ sym: 'O', x: 0, y: 0, z: 0.1173 }, { sym: 'H', x: 0, y: 0.7572, z: -0.4692 }, { sym: 'H', x: 0, y: -0.7572, z: -0.4692 }];
const CASES = [[water, 'water', 'STO-3G', -74.96302314, 13.18773, 3.542e-3], [water, 'water', '6-31G', -75.98397447, 9.42122, 1.503e-2]];
let bad = 0;
for (const [atoms, name, basis, e, ex, f] of CASES) {
  const r = runCalculation({ atoms, basis, nroots: 3 }), s = r.states[0];
  const ok = Math.abs(r.energy - e) < 1e-6 && Math.abs(s.eV - ex) < 2e-5 && Math.abs(s.f - f) / f < 1e-3;
  if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, basis, r.energy.toFixed(8), s.eV.toFixed(5), s.f.toExponential(3));
}
const b = runCalculation({ atoms: geo('1,3-Butadiene'), basis: '6-31G*', nroots: 2 }), s = b.states[0];   // geometry rounded to 4 decimals, so a looser tolerance
const ok = Math.abs(s.eV - 6.788) < 2e-3 && Math.abs(s.f - 1.167) < 2e-3; if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', 'butadiene 6-31G* (d functions, Davidson)', s.eV.toFixed(4), s.f.toFixed(4));
process.exit(bad ? 1 : 0);
