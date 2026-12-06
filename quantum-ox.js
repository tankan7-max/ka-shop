// "Oxidation and oligomerisation" panel of quantum.html: computes the spectra of thiophene monomer, dimer and trimer in their neutral, radical-cation
// and dication forms with qchem-engine.js (in a Web Worker), shows how the lowest bright band moves, and mixes the species into the colour of a liquid.
// It shows the spectra and colours of the species. It does NOT simulate how fast anything forms (no kinetics, no reaction energies).
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const CAP = 140, CHARGE_NAME = { 0: 'neutral', 1: 'radical cation', 2: 'dication' }, COLOURS = ['#1b6a60', '#b3261e', '#3a63c9', '#c77700', '#7a3fb0', '#2b7a9b', '#8a8a00', '#c2185b', '#4d4d4d'];
  let results = new Map(), worker = null, species = [];   // results: key "n,q" -> engine result
  const fam = () => QCHEM_SPECIES.filter(s => s.family === $('oxFam').value);
  const key = (n, q) => n + ',' + q, label = (sp, q) => `${sp.name.replace(/^.*? (monomer|dimer|trimer)$/, '$1')}${q ? ' ' + CHARGE_NAME[q] : ''}`;
  const atomsOf = sp => sp.atoms.map(a => ({ sym: a[0], x: a[1], y: a[2], z: a[3] }));

  function buildGrid() {
    species = fam(); results = new Map(); const tb = $('oxGrid').tBodies[0]; tb.textContent = '';
    species.forEach(sp => { const tr = tb.insertRow(), nb = nbfFor(atomsOf(sp), $('oxBasis').value); tr.insertCell().textContent = sp.name.replace(/^.*? /, '') + ` (${sp.atoms.length} atoms, ${nb} basis functions)`;
      [0, 1, 2].forEach(q => { const c = tr.insertCell(), cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = `ox_${sp.n}_${q}`; cb.setAttribute('aria-label', `${sp.name} ${CHARGE_NAME[q]}`);
        cb.checked = nb <= CAP && (q === 0 || sp.n <= 2); cb.disabled = nb > CAP; if (nb > CAP) cb.title = `Too large for ${$('oxBasis').value} (limit ${CAP} basis functions)`; c.appendChild(cb); }); });
    $('oxOut').hidden = true; $('oxMix').hidden = true;
  }
  const selected = () => species.flatMap(sp => [0, 1, 2].filter(q => $(`ox_${sp.n}_${q}`).checked).map(q => ({ sp, q })));

  function runOne(sp, q, onProg) {
    return new Promise((resolve, reject) => {
      let w; try { w = new Worker('qchem-engine.js'); } catch (e) { reject(new Error('This browser could not start the calculation worker: ' + e.message)); return; }
      worker = w;
      w.onmessage = ev => { const m = ev.data; if (m.type === 'progress') onProg(m); else if (m.type === 'result') { w.terminate(); worker = null; resolve(m.result); } else if (m.type === 'error') { w.terminate(); worker = null; reject(new Error(m.message)); } };
      w.onerror = ev => { w.terminate(); worker = null; reject(new Error('The calculation stopped unexpectedly' + (ev.message ? ': ' + ev.message : ' (it may have run out of memory).'))); };
      w.postMessage({ type: 'run', atoms: atomsOf(sp), charge: q, basis: $('oxBasis').value, nroots: 10, frozenCore: true, maxBasis: CAP });
    });
  }
  async function runSelected() {
    const todo = selected(); if (!todo.length) { $('oxStatus').textContent = 'Tick at least one species.'; return; }
    $('oxRun').disabled = true; $('oxCancel').hidden = false; $('oxProg').hidden = false; $('oxErr').hidden = true; let cancelled = false; $('oxCancel').onclick = () => { cancelled = true; if (worker) worker.terminate(); worker = null; };
    try {
      for (let i = 0; i < todo.length; i++) {
        const { sp, q } = todo[i]; if (results.has(key(sp.n, q))) continue;
        const r = await runOne(sp, q, m => { const fr = { Integrals: 0.35 * m.frac, SCF: 0.35 + 0.15 * m.frac, 'Excited states': 0.5 + 0.5 * m.frac }[m.stage] ?? 1; $('oxProg').value = (i + Math.min(1, fr)) / todo.length; $('oxStatus').textContent = `${i + 1} of ${todo.length}: ${label(sp, q)}. ${m.stage}: ${m.msg}`; });
        results.set(key(sp.n, q), r); render();
      }
      $('oxStatus').textContent = 'Finished.';
    } catch (e) { $('oxStatus').textContent = cancelled ? 'Cancelled.' : ''; if (!cancelled) { $('oxErr').textContent = e.message; $('oxErr').hidden = false; } }
    $('oxRun').disabled = false; $('oxCancel').hidden = true; $('oxProg').hidden = true; render();
  }

  // ---- spectra and colours
  const corrected = (r, q) => { const c = typeof QCHEM_CALIB !== 'undefined' ? QCHEM_CALIB[r.basis] : null; return r.states.map(s => (q === 0 && c) ? { ...s, E: c.a * s.eV + c.b } : { ...s, E: s.eV }); };   // only neutral species have a calibration
  function epsFn(r, q) { const st = corrected(r, q), fw = +$('fwhm').value * 8065.544; return l => { const nu = 1e7 / l; let e = 0; for (const s of st) { if (s.f <= 0) continue; const nu0 = s.E * 8065.544, d = nu - nu0, pk = s.f / (4.319e-9 * 1.0645 * fw); e += pk * Math.exp(-4 * Math.LN2 * (d / fw) ** 2); } return e; }; }
  const firstBright = (r, q) => corrected(r, q).filter(s => s.f > 0.05).sort((a, b) => a.E - b.E)[0];
  const fmt = v => v >= 0.01 ? v.toFixed(2) : v.toExponential(1);

  function render() {
    const done = species.flatMap(sp => [0, 1, 2].filter(q => results.has(key(sp.n, q))).map(q => ({ sp, q, r: results.get(key(sp.n, q)) })));
    $('oxOut').hidden = !done.length; if (!done.length) return;
    const tb = $('oxRes').tBodies[0]; tb.textContent = '';
    for (const { sp, q, r } of done) {
      const b = firstBright(r, q), tr = tb.insertRow(), eps = epsFn(r, q), ap = QColour.appearance(l => eps(l), null, 1);
      const cells = [label(sp, q), r.nbf, r.open ? r.s2.toFixed(2) + (r.s2 > 1.0 ? ' ⚠' : '') : 'n/a (closed shell)',
        b ? `${b.E.toFixed(2)} eV, ${(1239.841984 / b.E).toFixed(0)} nm, f ${b.f.toFixed(2)}` + (q === 0 ? ` (raw ${b.eV.toFixed(2)})` : ' (raw)') : 'none below ' + Math.max(...r.states.map(s => s.eV)).toFixed(1) + ' eV',
        q === 0 ? (-r.orbitalEnergies[r.nocc - 1] * HARTREE_EV).toFixed(2) + ' eV' : '–'];
      cells.forEach(v => { tr.insertCell().textContent = v; });
      const c = tr.insertCell(), sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = ap.hex; sw.title = ap.name; sw.setAttribute('role', 'img'); sw.setAttribute('aria-label', ap.name); c.appendChild(sw); c.appendChild(document.createTextNode(' ' + ap.name));
    }
    buildMix(done); drawSpectra(done); updateMix();
  }

  function buildMix(done) {
    const box = $('oxMixRows'), old = {}; box.querySelectorAll('[data-k]').forEach(e => { old[e.dataset.k] = { on: e.querySelector('input[type=checkbox]').checked, v: e.querySelector('input[type=range]').value }; }); box.textContent = '';
    done.filter(d => !(d.sp.n === 1 && d.q === 0)).forEach(({ sp, q }) => {
      const k = key(sp.n, q), row = document.createElement('div'); row.className = 'mixrow'; row.dataset.k = k;
      row.innerHTML = `<label><input type="checkbox"> <span></span></label><input type="range" min="-9" max="-1" step="0.1" aria-label="mole fraction of ${label(sp, q)}"><output></output>`;
      row.querySelector('span').textContent = label(sp, q); const cb = row.querySelector('input[type=checkbox]'), rg = row.querySelector('input[type=range]'); cb.checked = old[k] ? old[k].on : false; rg.value = old[k] ? old[k].v : -4;
      const upd = () => { row.querySelector('output').textContent = cb.checked ? (Math.pow(10, +rg.value) * 100).toPrecision(2) + ' mol%' : 'not included'; updateMix(); };
      cb.onchange = upd; rg.oninput = upd; box.appendChild(row); row.querySelector('output').textContent = cb.checked ? '' : 'not included'; if (cb.checked) upd();
    });
    $('oxMix').hidden = false;
  }
  function mixture() {
    const f = fam(), mono = f[0], c0 = 1000 * mono.density / molarMass(atomsOf(mono)), parts = [], m0 = results.get(key(1, 0));
    const rows = [...$('oxMixRows').querySelectorAll('[data-k]')].filter(r => r.querySelector('input[type=checkbox]').checked).map(r => ({ k: r.dataset.k, x: Math.pow(10, +r.querySelector('input[type=range]').value) }));
    const xs = rows.reduce((t, r) => t + r.x, 0); if (m0) parts.push({ name: 'monomer', x: Math.max(0, 1 - xs), eps: epsFn(m0, 0) });
    rows.forEach(r => { const [n, q] = r.k.split(',').map(Number); parts.push({ name: label(f[n - 1], q), x: r.x, eps: epsFn(results.get(r.k), q) }); });
    return { c0, parts };
  }
  function updateMix() {
    if (!results.size || !$('oxMixRows')) return; const { c0, parts } = mixture(), path = +$('oxPath').value;
    const ap = QColour.appearance(l => parts.reduce((t, p) => t + p.x * c0 * p.eps(l), 0), 1, path);
    $('oxSwatch').style.background = ap.hex; $('oxSwatch').setAttribute('aria-label', 'Colour of the mixture: ' + ap.name); $('oxColName').textContent = ap.name.charAt(0).toUpperCase() + ap.name.slice(1) + '  ' + ap.hex;
    const vis = ap.absorbMax * 1 * path > 0.02 || parts.some(p => p.name !== 'monomer');
    $('oxColText').textContent = `Neat liquid (${fmt(c0)} M of monomer, ${fam()[0].density} g/mL), layer ${$('oxPath').selectedOptions[0].text}. ` + (ap.absorbs ? `The mixture absorbs ${ap.absorbs} light (strongest near ${ap.absorbNm} nm), so it looks ${ap.name}.` : 'No visible absorption is predicted for this mixture, so it looks colourless.');
  }
  function drawSpectra(done) {
    const cv = $('oxPlot'), dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    const L = 56, R = 12, T = 12, B = 40, pw = w - L - R, ph = h - T - B, lo = 200, hi = 1000, nm = []; for (let i = 0; i < 400; i++) nm.push(lo + (hi - lo) * i / 399);
    const curves = done.map(({ sp, q, r }) => ({ name: label(sp, q), y: nm.map(epsFn(r, q)) })), ymax = Math.max(1, ...curves.map(c => Math.max(...c.y))) * 1.08;
    g.strokeStyle = '#dfe5e4'; g.fillStyle = '#5f6b70'; g.font = '12px system-ui, sans-serif'; g.textAlign = 'center';
    for (let v = 200; v <= 1000; v += 100) { const x = L + (v - lo) / (hi - lo) * pw; g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.fillText(v, x, T + ph + 16); }
    g.textAlign = 'right'; for (let k = 0; k <= 4; k++) { const v = ymax * k / 4, y = T + ph - k / 4 * ph; g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke(); g.fillText(v >= 1e4 ? (v / 1e3).toFixed(0) + 'k' : v.toFixed(0), L - 6, y + 4); }
    // the visible range, lightly shaded
    g.fillStyle = 'rgba(230,161,0,.10)'; g.fillRect(L + (380 - lo) / (hi - lo) * pw, T, (780 - 380) / (hi - lo) * pw, ph);
    curves.forEach((c, i) => { g.strokeStyle = COLOURS[i % COLOURS.length]; g.lineWidth = 2; g.setLineDash(i >= COLOURS.length ? [5, 4] : []); g.beginPath(); c.y.forEach((v, k) => { const x = L + k / 399 * pw, y = T + ph - v / ymax * ph; k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); });
    g.setLineDash([]); g.strokeStyle = '#9aa7ab'; g.strokeRect(L, T, pw, ph); g.fillStyle = '#1d2327'; g.textAlign = 'center'; g.font = '13px system-ui, sans-serif'; g.fillText('Wavelength (nm); shaded = visible light', L + pw / 2, h - 6);
    $('oxLegend').innerHTML = ''; curves.forEach((c, i) => { const s = document.createElement('span'); s.innerHTML = `<i style="background:${COLOURS[i % COLOURS.length]}"></i>`; s.appendChild(document.createTextNode(c.name)); $('oxLegend').appendChild(s); });
  }
  const preset = spec => { document.querySelectorAll('#oxMixRows [data-k]').forEach(r => { const k = r.dataset.k, cb = r.querySelector('input[type=checkbox]'), rg = r.querySelector('input[type=range]'); cb.checked = k in spec; if (k in spec) rg.value = spec[k]; cb.onchange(); }); };

  $('oxFam').onchange = buildGrid; $('oxBasis').onchange = buildGrid; $('oxRun').onclick = runSelected; $('oxPath').oninput = updateMix; $('fwhm').addEventListener('input', () => { if (results.size) { render(); } });
  $('oxFresh').onclick = () => preset({}); $('oxAged').onclick = () => preset({ '2,0': -3, '3,0': -4 }); $('oxOxid').onclick = () => preset({ '2,0': -3, '3,0': -4, '2,1': -5, '3,1': -5 }); $('oxDica').onclick = () => preset({ '2,0': -3, '2,2': -4, '3,2': -4 });
  window.addEventListener('resize', () => { if (results.size) render(); });
  buildGrid(); window.__ox = { get results() { return results; }, mixture };
})();
