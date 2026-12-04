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
      ('p-Benzoquinone', 'O=C1C=CC(=O)C=C1', 'Yellow in reality (weak n→π* band near 440 nm). The method places that band too far into the UV and predicts colourless: a known limit.'),
      ('p-Nitroaniline', 'Nc1ccc(cc1)[N+](=O)[O-]', 'Yellow in reality (charge-transfer band near 380 nm). The method predicts colourless: a known limit.'),
      ('Azulene', 'C1=CC=C2C=CC=C2C=C1', 'Blue in reality (weak band near 700 nm). CIS is known to fail for azulene: expect a wrong colour here.')]
# Approximate liquid densities in g/mL near room temperature or the boiling point, quoted from memory (good to a few percent); the colour card
# only uses them to turn "neat liquid" into a concentration (M = 1000 * density / molar mass), and the page lets you change the value.
DENSITY = {'Water': 0.997, 'Formaldehyde': 0.815, 'Acetone': 0.791, 'Ethylene': 0.57, '1,3-Butadiene': 0.62, 'Benzene': 0.877, 'Pyridine': 0.982,
           'Naphthalene': 1.14, 'p-Benzoquinone': 1.32, 'p-Nitroaniline': 1.44, 'Azulene': 1.0}
out = []
for name, smi, note in EX:
    m = Chem.AddHs(Chem.MolFromSmiles(smi)); AllChem.EmbedMolecule(m, randomSeed=7); AllChem.MMFFOptimizeMolecule(m, maxIters=2000)
    c = m.GetConformer()
    out.append({'name': name, 'note': note, 'charge': 0, 'density': DENSITY[name], 'atoms': [[a.GetSymbol(), *[round(x, 4) for x in c.GetAtomPosition(a.GetIdx())]] for a in m.GetAtoms()]})
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'qchem-examples.js')
open(path, 'w').write('const QCHEM_EXAMPLES = ' + json.dumps(out, separators=(',', ':')) + ';\n')
print('wrote', path)
