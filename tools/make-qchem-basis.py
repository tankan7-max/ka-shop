"""Writes qchem-basis.js: the Gaussian basis sets used by the in-browser quantum chemistry page (quantum.html),
copied from PySCF's built-in library (which holds the published Pople / STO-nG sets).

    python3 tools/make-qchem-basis.py          (needs:  pip install pyscf)

Each basis is { element: [ [L, [[exponent, coefficient], ...]], ... ] }: one entry per shell, one coefficient per primitive,
for H to Ar. The coefficients belong to normalised primitive Gaussians, as in the published tables.
"""
import json, os, sys
from pyscf import gto
from pyscf.data.elements import ELEMENTS

NAMES = {'sto-3g': 'STO-3G', '3-21g': '3-21G', '6-31g': '6-31G', '6-31g*': '6-31G*'}
out = {}
for key, label in NAMES.items():
    b = {}
    for z in range(1, 19):
        sym = ELEMENTS[z]
        shells = []
        for sh in gto.basis.load(key, sym):
            L = sh[0]
            prims = sh[1:]
            ncol = len(prims[0]) - 1
            for c in range(ncol):   # a general contraction becomes one shell per column
                shells.append([L, [[round(p[0], 10), round(p[1 + c], 10)] for p in prims if p[1 + c] != 0.0]])
        b[sym] = shells
    out[label] = b
here = os.path.dirname(os.path.abspath(__file__))
path = os.path.join(here, '..', 'qchem-basis.js')
with open(path, 'w') as f:
    f.write('// Gaussian basis sets (STO-3G, 3-21G, 6-31G, 6-31G*) for H to Ar, from PySCF. Made by tools/make-qchem-basis.py. Do not edit by hand.\n')
    f.write('const QCHEM_BASIS = ' + json.dumps(out, separators=(',', ':')) + ';\n')
    f.write("if (typeof module !== 'undefined') module.exports = QCHEM_BASIS;\n")
print('wrote', path, os.path.getsize(path) // 1024, 'KB')
