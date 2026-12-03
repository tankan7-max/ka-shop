// Molecule editing for quantum.html: bonds with orders, change element, add / delete atoms, fix hydrogens, and a small geometry clean-up.
// Plain functions on a model { atoms: [{sym,x,y,z}] (Angstrom), bonds: [{a,b,o}] } with o = 1, 1.5 (aromatic), 2 or 3. Nothing here mutates its input.
//
// The clean-up is a very simple force field (ideal bond lengths from covalent radii, ideal angles from the bonding, planar double bonds, soft
// repulsion between atoms that are not neighbours). It is meant to turn an edit into a reasonable starting shape, not to be accurate:
// bond lengths are good to about 0.03 A and angles to a few degrees. For a careful study, optimise the geometry in a proper program first.
'use strict';
const QEdit = (() => {
  const COV = { H: .31, He: .28, Li: 1.28, Be: .96, B: .84, C: .76, N: .71, O: .66, F: .57, Ne: .58, Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07, S: 1.05, Cl: 1.02, Ar: 1.06 };
  const VAL = { H: 1, B: 3, C: 4, N: 3, O: 2, F: 1, Al: 3, Si: 4, P: 3, S: 2, Cl: 1 };   // usual number of bonds; elements not listed are never given or stripped of hydrogens
  const VDW = { H: 1.1, He: 1.4, Li: 1.8, Be: 1.5, B: 1.9, C: 1.7, N: 1.55, O: 1.52, F: 1.47, Ne: 1.54, Na: 2.3, Mg: 1.7, Al: 2.0, Si: 2.1, P: 1.8, S: 1.8, Cl: 1.75, Ar: 1.88 };
  const OF = { 1: 1, 1.5: 0.915, 2: 0.875, 3: 0.78 };   // bond length relative to the single-bond length
  const key = (i, j) => i < j ? i * 100000 + j : j * 100000 + i;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clone = m => ({ atoms: m.atoms.map(a => ({ ...a })), bonds: m.bonds.map(b => ({ ...b })) });
  const adj = m => { const A = m.atoms.map(() => []); m.bonds.forEach(b => { A[b.a].push({ j: b.b, o: b.o }); A[b.b].push({ j: b.a, o: b.o }); }); return A; };

  // Which atoms are bonded, and with what order, from the distances alone.
  function perceive(atoms) {
    const bonds = [];
    for (let i = 0; i < atoms.length; i++) for (let j = 0; j < i; j++) {
      const s = COV[atoms[i].sym] + COV[atoms[j].sym], d = dist(atoms[i], atoms[j]); if (d > 1.25 * s) continue;
      let o = 1; if (atoms[i].sym !== 'H' && atoms[j].sym !== 'H') { const r = d / s; o = r < 0.80 ? 3 : r < 0.90 ? 2 : r < 0.95 ? 1.5 : 1; }
      bonds.push({ a: j, b: i, o });
    }
    return { atoms: atoms.map(a => ({ ...a })), bonds };
  }

  function removeAtoms(m, set) {   // returns { model, map } where map[old] = new index or -1
    const map = new Array(m.atoms.length).fill(-1); let k = 0; m.atoms.forEach((_, i) => { if (!set.has(i)) map[i] = k++; });
    return { model: { atoms: m.atoms.filter((_, i) => !set.has(i)), bonds: m.bonds.filter(b => !set.has(b.a) && !set.has(b.b)).map(b => ({ a: map[b.a], b: map[b.b], o: b.o })) }, map };
  }

  // n new directions on the unit sphere that are as far as possible from the given ones and from each other
  function placeDirs(existing, n) {
    const out = []; if (n <= 0) return out; let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5;
    const cand = []; for (let k = 0; k < 60; k++) { const y = 1 - 2 * (k + .5) / 60, r = Math.sqrt(1 - y * y), th = k * 2.399963; cand.push([r * Math.cos(th), y, r * Math.sin(th)]); }
    for (let t = 0; t < n; t++) {
      let best = null, bs = -9; const all = existing.concat(out);
      for (const c of cand) { let mx = -1; for (const a of all) mx = Math.max(mx, dot(c, a)); if (-mx > bs) { bs = -mx; best = c; } }
      out.push(norm([best[0] + 0.2 * rnd(), best[1] + 0.2 * rnd(), best[2] + 0.2 * rnd()]));
    }
    for (let it = 0; it < 300; it++) for (let k = 0; k < n; k++) {
      let f = [0, 0, 0]; for (const o of existing.concat(out.filter((_, q) => q !== k))) { const d = [out[k][0] - o[0], out[k][1] - o[1], out[k][2] - o[2]], l = Math.hypot(...d) || 1e-3, w = 1 / (l * l * l); f[0] += d[0] * w; f[1] += d[1] * w; f[2] += d[2] * w; }
      out[k] = norm([out[k][0] + 0.05 * f[0], out[k][1] + 0.05 * f[1], out[k][2] + 0.05 * f[2]]);
    }
    return out;
  }

  function addHydrogens(m, i, n) {
    const p = m.atoms[i], ex = adj(m)[i].map(({ j }) => norm(sub(m.atoms[j], p))), len = COV[p.sym] + COV.H;
    placeDirs(ex, n).forEach(d => { m.atoms.push({ sym: 'H', x: p.x + d[0] * len, y: p.y + d[1] * len, z: p.z + d[2] * len }); m.bonds.push({ a: i, b: m.atoms.length - 1, o: 1 }); });
  }

  // Give each listed heavy atom the usual number of bonds by adding or removing hydrogens. Returns { model, map, added, removed }.
  function fixH(m0, idxs, force) {   // force: the user changed this atom on purpose, so aromatic N, O, S are treated like pyridine-type atoms
    const m = clone(m0), rem = new Set(); let added = 0;
    for (const i of idxs) {
      if (i >= m.atoms.length) continue; const a = m.atoms[i]; if (a.sym === 'H' || !VAL[a.sym]) continue;
      const A = adj(m)[i], arom = A.filter(x => x.o === 1.5).length;
      if (!force && arom >= 2 && 'NOSP'.includes(a.sym)) continue;   // aromatic N, O, S: whether it carries an H cannot be told from the bonds, so leave it alone
      const alive = A.filter(x => !rem.has(x.j)), sum = alive.reduce((t, x) => t + x.o, 0), diff = VAL[a.sym] - sum, n = diff >= 0 ? Math.floor(diff + 0.4) : Math.ceil(diff - 0.4);
      if (n > 0) { addHydrogens(m, i, n); added += n; }
      else if (n < 0) { alive.filter(x => m.atoms[x.j].sym === 'H').map(x => x.j).reverse().slice(0, -n).forEach(j => rem.add(j)); }
    }
    const r = removeAtoms(m, rem); return { model: r.model, map: r.map, added, removed: rem.size };
  }

  function idealAngle(m, A, c) {
    const nb = A[c], k = nb.length, sum = nb.reduce((t, x) => t + x.o, 0), unsat = sum - k, s = m.atoms[c].sym;
    if (k === 2 && unsat >= 1.9) return 180; if (unsat >= 0.4) return 120;
    return s === 'O' ? 104.5 : s === 'N' ? 107 : (s === 'S' || s === 'P') ? 98 : 109.5;
  }

  // Tidy the geometry. Only the atoms in `movable` (a list of indices) move; null means all of them.
  function relax(m0, movable) {
    const m = clone(m0), n = m.atoms.length; if (n < 2) return m;
    const A = adj(m), mv = new Uint8Array(n); if (movable) movable.forEach(i => { mv[i] = 1; }); else mv.fill(1);
    const T = [], near = new Set(), bd = new Map(), sym = i => m.atoms[i].sym;
    m.bonds.forEach(b => { const d = (COV[sym(b.a)] + COV[sym(b.b)]) * (OF[b.o] || 1); bd.set(key(b.a, b.b), d); T.push([b.a, b.b, d, 12, 0]); near.add(key(b.a, b.b)); });
    const theta = A.map((_, c) => A[c].length >= 2 ? idealAngle(m, A, c) : 109.5);
    for (let c = 0; c < n; c++) for (let p = 0; p < A[c].length; p++) for (let q = 0; q < p; q++) {
      const a = A[c][p].j, b = A[c][q].j, r1 = bd.get(key(c, a)), r2 = bd.get(key(c, b)), th = theta[c] * Math.PI / 180;
      T.push([a, b, Math.sqrt(r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos(th)), 3, 0]); near.add(key(a, b));
    }
    for (const bnd of m.bonds) {   // keep double and aromatic bonds flat: a-b=c-d lies in one plane, cis or trans as it already is
      if (bnd.o < 1.5) continue; const b = bnd.a, c = bnd.b, pb = m.atoms[b], pc = m.atoms[c], ex = norm(sub(pc, pb)), r2 = bd.get(key(b, c));
      for (const xa of A[b]) for (const xd of A[c]) {
        const a = xa.j, d = xd.j; if (a === c || d === b || a === d) continue;
        const va = sub(m.atoms[a], pb), vd = sub(m.atoms[d], pc), pa = va.map((x, k) => x - dot(va, ex) * ex[k]), pd = vd.map((x, k) => x - dot(vd, ex) * ex[k]), cis = dot(pa, pd) > 0;
        const r1 = bd.get(key(a, b)), r3 = bd.get(key(c, d)), t1 = theta[b] * Math.PI / 180, t2 = theta[c] * Math.PI / 180;
        const ax = r1 * Math.cos(t1), ay = r1 * Math.sin(t1), dx = r2 - r3 * Math.cos(t2), dy = r3 * Math.sin(t2) * (cis ? 1 : -1);
        T.push([a, d, Math.hypot(ax - dx, ay - dy), 3, 0]); near.add(key(a, d));
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if ((mv[i] || mv[j]) && !near.has(key(i, j))) T.push([i, j, 0.72 * (VDW[sym(i)] + VDW[sym(j)]), 0.6, 1]);
    let X = new Float64Array(3 * n); m.atoms.forEach((a, i) => { X[3 * i] = a.x; X[3 * i + 1] = a.y; X[3 * i + 2] = a.z; });
    const energy = (P, g) => {
      let E = 0; if (g) g.fill(0);
      for (const [i, j, d0, k, rep] of T) {
        const dx = P[3 * i] - P[3 * j], dy = P[3 * i + 1] - P[3 * j + 1], dz = P[3 * i + 2] - P[3 * j + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        if (rep && d >= d0) continue; const e = d - d0; E += k * e * e;
        if (g) { const f = 2 * k * e / d; g[3 * i] += f * dx; g[3 * i + 1] += f * dy; g[3 * i + 2] += f * dz; g[3 * j] -= f * dx; g[3 * j + 1] -= f * dy; g[3 * j + 2] -= f * dz; }
      }
      return E;
    };
    const g = new Float64Array(3 * n); let alpha = 0.02;
    for (let it = 0; it < 1500; it++) {
      const E = energy(X, g); for (let i = 0; i < n; i++) if (!mv[i]) { g[3 * i] = g[3 * i + 1] = g[3 * i + 2] = 0; }
      let gm = 0; for (let i = 0; i < g.length; i++) gm = Math.max(gm, Math.abs(g[i])); if (gm < 1e-4) break;
      let ok = false; while (alpha > 1e-10) { const Xn = X.map((v, i) => v - alpha * g[i]); if (energy(Xn, null) < E) { X = Xn; alpha *= 1.3; ok = true; break; } alpha *= 0.5; }
      if (!ok) break;
    }
    m.atoms.forEach((a, i) => { a.x = X[3 * i]; a.y = X[3 * i + 1]; a.z = X[3 * i + 2]; }); return m;
  }

  // Twist one end of a double bond about the bond axis into the nearest flat arrangement (so the clean-up has a consistent cis/trans picture).
  function planarize(m, b, c) {
    const A = adj(m), side = new Set([c]); let fr = [c];
    while (fr.length) { const nx = []; for (const i of fr) for (const x of A[i]) if (x.j !== b && !side.has(x.j)) { side.add(x.j); nx.push(x.j); } fr = nx; }
    if (side.has(b)) return;   // part of a ring: cannot be twisted freely
    for (const x of A[c]) if (x.j === b) continue;
    const pb = m.atoms[b], ex = norm(sub(m.atoms[c], pb)), pc = m.atoms[c], na = A[b].filter(x => x.j !== c).map(x => x.j), nd = A[c].filter(x => x.j !== b).map(x => x.j);
    if (!na.length || !nd.length) return;
    const perp = (i, o) => { const v = sub(m.atoms[i], o); const k = dot(v, ex); return [v[0] - k * ex[0], v[1] - k * ex[1], v[2] - k * ex[2]]; };
    const u = norm(perp(na[0], pb)), w = [ex[1] * u[2] - ex[2] * u[1], ex[2] * u[0] - ex[0] * u[2], ex[0] * u[1] - ex[1] * u[0]];
    const az = v => Math.atan2(dot(v, w), dot(v, u)), A1 = na.map(i => az(perp(i, pb))), A2 = nd.map(i => az(perp(i, pc)));
    let best = 0, bc = 1e9;
    for (let t = 0; t < 360; t += 2) { const th = t * Math.PI / 180; let cost = 0; for (const a of A1) for (const d of A2) { const phi = Math.cos(a - d - th); cost += 1 - Math.abs(phi); } if (cost < bc) { bc = cost; best = th; } }
    const co = Math.cos(best), si = Math.sin(best);
    for (const i of side) { const p = m.atoms[i], v = sub(p, pc), k = dot(v, ex), par = [k * ex[0], k * ex[1], k * ex[2]], pp = [v[0] - par[0], v[1] - par[1], v[2] - par[2]], cr = [ex[1] * pp[2] - ex[2] * pp[1], ex[2] * pp[0] - ex[0] * pp[2], ex[0] * pp[1] - ex[1] * pp[0]];
      p.x = pc.x + par[0] + pp[0] * co + cr[0] * si; p.y = pc.y + par[1] + pp[1] * co + cr[1] * si; p.z = pc.z + par[2] + pp[2] * co + cr[2] * si; }
  }

  function nearby(m, touched, depth) {   // the touched atoms and everything within `depth` bonds of them
    const A = adj(m), seen = new Set(touched); let frontier = [...seen];
    for (let d = 0; d < depth; d++) { const nxt = []; for (const i of frontier) for (const x of A[i]) if (!seen.has(x.j)) { seen.add(x.j); nxt.push(x.j); } frontier = nxt; }
    return [...seen];
  }
  const finish = (m, touched, msg, sel) => { const t = touched.filter(i => i >= 0); return { model: relax(m, nearby(m, t, 2)), msg, sel: sel || t.slice(0, 1) }; };

  // ---- the operations ----
  function addAtom(m0, parent, sym) {
    const m = clone(m0);
    if (parent == null) { if (m.atoms.length) throw new Error('Select the atom you want to attach the new atom to.'); m.atoms.push({ sym, x: 0, y: 0, z: 0 }); const f = fixH(m, [0]); return finish(f.model, [0], `Started a new molecule with ${sym}${f.added ? ' and filled its bonds with hydrogens' : ''}.`, [0]); }
    const p = m.atoms[parent], A = adj(m)[parent], sum = A.reduce((t, x) => t + x.o, 0), hs = A.filter(x => m.atoms[x.j].sym === 'H');
    if (p.sym === 'H' && A.length) throw new Error('A hydrogen can have only one bond. Change it to another element instead (for example H to O makes an OH group).');
    let dir, rem = new Set(), subst = false;
    if (VAL[p.sym] - sum < 0.5 && hs.length) { dir = norm(sub(m.atoms[hs[0].j], p)); rem.add(hs[0].j); subst = true; }   // a full atom: the new atom takes the place of one hydrogen
    else dir = placeDirs(A.map(x => norm(sub(m.atoms[x.j], p))), 1)[0];
    const len = COV[p.sym] + COV[sym]; m.atoms.push({ sym, x: p.x + dir[0] * len, y: p.y + dir[1] * len, z: p.z + dir[2] * len }); const ni = m.atoms.length - 1; m.bonds.push({ a: parent, b: ni, o: 1 });
    const r = removeAtoms(m, rem), np = r.map[parent], nn = r.map[ni], f = fixH(r.model, [nn]);
    return finish(f.model, [np, nn], `Added ${sym}${subst ? ' in place of a hydrogen' : ''}${f.added ? ` with ${f.added} hydrogen${f.added > 1 ? 's' : ''}` : ''}.`, [f.map[nn]]);
  }
  function deleteAtoms(m0, idxs) {
    const m = clone(m0), A = adj(m), del = new Set(idxs), loose = [];
    for (const i of idxs) if (m.atoms[i].sym !== 'H') for (const x of A[i]) if (m.atoms[x.j].sym === 'H' && A[x.j].length === 1) del.add(x.j);   // its own hydrogens go with it
    for (const i of del) for (const x of A[i]) if (!del.has(x.j) && m.atoms[i].sym !== 'H') loose.push(x.j);
    const r = removeAtoms(m, del), heavy = [...new Set(loose)].map(i => r.map[i]).filter(i => i >= 0 && r.model.atoms[i].sym !== 'H'), f = fixH(r.model, heavy);
    return finish(f.model, heavy.map(i => f.map[i]).filter(i => i >= 0), `Deleted ${del.size} atom${del.size > 1 ? 's' : ''}${f.added ? ' and refilled the open bonds with hydrogens' : ''}.`, []);
  }
  function setElement(m0, i, sym) {
    const m = clone(m0), A = adj(m)[i]; if (m.atoms[i].sym === sym) throw new Error('That atom already is ' + sym + '.');
    if (sym === 'H' && A.length > 1) throw new Error('A hydrogen can have only one bond. Delete the extra bonds first.');
    if (sym === 'H') m.bonds.forEach(b => { if (b.a === i || b.b === i) b.o = 1; });
    m.atoms[i].sym = sym; const f = fixH(m, [i], true);
    return finish(f.model, [f.map[i]], `Changed to ${sym}${f.added ? ' and added hydrogens' : ''}${f.removed ? ' and removed ' + f.removed + ' hydrogen' + (f.removed > 1 ? 's' : '') : ''}.`, [f.map[i]]);
  }
  function setBond(m0, i, j, order) {   // order 0 removes the bond
    const m = clone(m0), b = m.bonds.find(x => (x.a === i && x.b === j) || (x.a === j && x.b === i));
    if (order === 0) { if (!b) throw new Error('These atoms are not bonded.'); m.bonds = m.bonds.filter(x => x !== b); }
    else if (b) b.o = order; else { if (dist(m.atoms[i], m.atoms[j]) > 3.2) throw new Error('These atoms are far apart. Add atoms bonded to each other instead.'); m.bonds.push({ a: Math.min(i, j), b: Math.max(i, j), o: order }); }
    const f = fixH(m, [i, j]); if (order >= 1.5) planarize(f.model, f.map[i], f.map[j]);
    return finish(f.model, [f.map[i], f.map[j]], order === 0 ? 'Removed the bond.' : `Bond order is now ${order === 1.5 ? 'aromatic (1.5)' : order}.${f.removed ? ' Removed ' + f.removed + ' hydrogen' + (f.removed > 1 ? 's' : '') + '.' : ''}${f.added ? ' Added ' + f.added + ' hydrogen' + (f.added > 1 ? 's' : '') + '.' : ''}`, [f.map[i], f.map[j]]);
  }
  function cycleBond(m, i, j) { const b = m.bonds.find(x => (x.a === i && x.b === j) || (x.a === j && x.b === i)); return setBond(m, i, j, !b ? 1 : b.o === 1 ? 2 : b.o === 2 ? 3 : 1); }
  function fixHydrogens(m, idxs) {
    const ids = idxs && idxs.length ? idxs : m.atoms.map((_, i) => i), f = fixH(m, ids);
    return finish(f.model, ids.map(i => f.map[i]).concat(f.model.atoms.map((_, i) => i).filter(i => i >= m.atoms.length)), f.added || f.removed ? `Added ${f.added} and removed ${f.removed} hydrogens.` : 'The hydrogens were already right.', idxs ? idxs.map(i => f.map[i]).filter(i => i >= 0) : []);
  }
  const relaxAll = m => ({ model: relax(m, null), msg: 'Geometry cleaned up (a rough force-field clean-up, not a quantum-chemical optimisation).', sel: [] });

  return { COV, VAL, perceive, addAtom, deleteAtoms, setElement, setBond, cycleBond, fixHydrogens, relaxAll, relax, adj };
})();
if (typeof module !== 'undefined') module.exports = QEdit;
