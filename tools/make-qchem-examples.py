#!/usr/bin/env python3
"""Writes qchem-examples.js: starting geometries for the example molecules on quantum.html.
Needs RDKit (pip install rdkit). Geometries come from RDKit's ETKDG embedding and an MMFF94 force-field clean-up, which is
good enough as a starting point; a real study would use a quantum-chemistry geometry optimisation first."""
import json, os
from rdkit import Chem
from rdkit.Chem import AllChem
EX = [('Water', 'O', 'The smallest test: first absorption is in the vacuum UV.'),
      ('Formaldehyde', 'C=O', 'A weak n→π* band (about 4 eV in experiment).'),
      ('Acetone', 'CC(C)=O', 'Weak n→π* near 4.5 eV.'),
      ('Ethylene', 'C=C', 'The simplest π→π* transition (about 7.7 eV in experiment).'),
      ('1,3-Butadiene', 'C=CC=C', 'Conjugation lowers the π→π* energy (about 5.9 eV).'),
      ('Benzene', 'c1ccccc1', 'Strong degenerate E1u band (about 6.9 eV).'),
      ('Pyridine', 'c1ccncc1', 'Aromatic ring with a nitrogen lone pair.'),
      ('Naphthalene', 'c1ccc2ccccc2c1', 'Two rings: bands near 4.5 and 5.9 eV. Takes the longest.'),
      ('p-Benzoquinone', 'O=C1C=CC(=O)C=C1', 'Yellow in reality (weak n→π* band near 440 nm). This method puts that band too far into the UV, so it predicts colourless: a known limit.'),
      ('p-Nitroaniline', 'Nc1ccc(cc1)[N+](=O)[O-]', 'Yellow in reality (charge-transfer band near 380 nm). The method predicts colourless: a known limit.'),
      ('Azulene', 'C1=CC=C2C=CC=C2C=C1', 'Blue in reality (weak band near 700 nm). CIS is known to fail badly for azulene, so it predicts colourless.')]
out = []
for name, smi, note in EX:
    m = Chem.AddHs(Chem.MolFromSmiles(smi)); AllChem.EmbedMolecule(m, randomSeed=7); AllChem.MMFFOptimizeMolecule(m, maxIters=2000)
    c = m.GetConformer()
    out.append({'name': name, 'note': note, 'charge': 0, 'atoms': [[a.GetSymbol(), *[round(x, 4) for x in c.GetAtomPosition(a.GetIdx())]] for a in m.GetAtoms()]})
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'qchem-examples.js')
open(path, 'w').write('const QCHEM_EXAMPLES = ' + json.dumps(out, separators=(',', ':')) + ';\n')
print('wrote', path)
