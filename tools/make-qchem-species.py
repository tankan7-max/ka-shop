#!/usr/bin/env python3
"""Writes qchem-species.js: geometries of thiophene oligomers (monomer, dimer, trimer) for the oxidation / oligomerisation panel of quantum.html.
Oligomers are linked alpha-to-alpha (2,5'-coupled, head-to-tail for 3-methoxythiophene), the way oxidative coupling of thiophenes joins them.
Geometries: RDKit ETKDG embedding, the lowest-energy MMFF94 conformer of 40 tries (an anti, slightly twisted arrangement). These are neutral-molecule
geometries; the program uses them unchanged for the oxidised species (a vertical picture, see the notes on the page). Needs RDKit."""
import json, os
from rdkit import Chem
from rdkit.Chem import AllChem
FAM = {
 '3-Methoxythiophene': {'density': 1.143, 'smiles': ['COc1ccsc1', 'COc1cc(-c2sccc2OC)sc1', 'COc1cc(sc1)-c1sc(-c2sccc2OC)cc1OC']},
 'Thiophene': {'density': 1.051, 'smiles': ['c1ccsc1', 'c1ccc(s1)-c1cccs1', 'c1ccc(s1)-c1ccc(s1)-c1cccs1']},
}
NAMES = ['monomer', 'dimer', 'trimer']
out = []
for fam, d in FAM.items():
    for n, smi in enumerate(d['smiles']):
        m = Chem.AddHs(Chem.MolFromSmiles(smi)); ids = AllChem.EmbedMultipleConfs(m, 40, randomSeed=11); res = AllChem.MMFFOptimizeMoleculeConfs(m, maxIters=5000)
        best = min(range(len(res)), key=lambda i: res[i][1]); c = m.GetConformer(ids[best])
        atoms = [[a.GetSymbol(), *[round(x, 4) for x in c.GetAtomPosition(a.GetIdx())]] for a in m.GetAtoms()]
        out.append({'family': fam, 'n': n + 1, 'name': f'{fam} {NAMES[n]}', 'smiles': smi, 'density': d['density'], 'atoms': atoms})
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'qchem-species.js')
open(path, 'w').write('const QCHEM_SPECIES = ' + json.dumps(out, separators=(',', ':')) + ';\n')
print('wrote', path, [(o['name'], len(o['atoms'])) for o in out])
