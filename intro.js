/* Uvodni koraki: 1 šola, 2 oprema, 3 gradnja (nato stran šole). */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const fmt = (x, d = 0) => Number(x).toLocaleString('sl-SI', { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { list: [], hits: [], hit: null, profile: null, loading: null, eq: null };

  function step(n) {
    document.querySelectorAll('.intro-step').forEach((s) => { s.hidden = s.id !== `step-${n}`; });
    document.querySelectorAll('.stepper li').forEach((li) => {
      const k = +li.dataset.step;
      li.toggleAttribute('aria-current', k === n); li.classList.toggle('done', k < n);
    });
    scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---- Korak 1 ------------------------------------------------------------
  const fromIndex = (x) => ({ id: `osm-${x.t}${x.id}`, name: x.n, label: x.a, lat: x.lat, lon: x.lon, osm: { t: x.t, id: x.id }, school: true });
  const hitHtml = (h, i) => `<button class="gen-hit" data-i="${i}"><b>${h.school ? '🏫 ' : '📍 '}${esc(h.name)}</b><span>${esc(h.label || 'naslov ni vpisan v OpenStreetMap')}</span></button>`;
  function showHits(title, extra = '') { $('#hits').innerHTML = (state.hits.length ? `<p class="sub">${title}</p>${state.hits.map(hitHtml).join('')}` : '') + extra; }
  $('#q').addEventListener('input', () => {
    const q = $('#q').value.trim();
    if (q.length < 2 || !state.list.length) { if (!q) $('#hits').innerHTML = ''; return; }
    state.hits = window.OSM.searchSchools(state.list, q).map(fromIndex);
    showHits('Izberi šolo:', state.hits.length ? '<button type="submit" form="search" class="gen-more">Ni na seznamu? Išči po naslovu ali kraju</button>' : '<p class="sub">Na seznamu ni zadetka. Pritisni »Poišči« za iskanje po naslovu.</p>');
  });
  $('#search').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = $('#q').value.trim(); if (!q) return;
    $('#hits').innerHTML = '<p class="sub">Iščem po naslovu …</p>';
    let res = [];
    try { res = await window.OSM.geocode(q); } catch (e) { $('#hits').innerHTML = '<p class="sub">Iskanje ni uspelo. Poskusi znova čez trenutek.</p>'; return; }
    state.hits = res.map((r) => ({ id: `adr-${r.lat.toFixed(5)}-${r.lon.toFixed(5)}`, name: r.isSchool ? r.name : q, label: r.label.split(',').slice(1, 4).join(',').trim(), lat: r.lat, lon: r.lon, school: r.isSchool }));
    if (state.list.length && res[0]) {
      const P = window.OSM.project(res[0].lat, res[0].lon);
      const near = state.list.map((x) => [Math.hypot(...P(x.lat, x.lon)), x]).filter(([d]) => d < 4000).sort((a, b) => a[0] - b[0]).slice(0, 6).map(([, x]) => fromIndex(x));
      state.hits = [...near, ...state.hits.filter((h) => !near.some((n) => n.name === h.name))];
    }
    showHits(state.hits.length ? 'Šole v bližini in zadetki:' : '', state.hits.length ? '' : '<p class="sub">Ničesar nisem našla. Poskusi s krajem ali naslovom.</p>');
  });
  $('#hits').addEventListener('click', (ev) => { const b = ev.target.closest('.gen-hit'); if (b) choose(state.hits[+b.dataset.i]); });
  document.querySelector('[data-example]').addEventListener('click', (ev) => { $('#q').value = ev.target.dataset.example; $('#q').dispatchEvent(new Event('input')); });

  window.OSM.loadSchoolIndex().then((l) => {
    state.list = l;
    $('#index-state').textContent = `Na seznamu je ${fmt(l.length)} šol iz OpenStreetMap. Ni tvoje? Poišči jo po naslovu.`;
    if ($('#q').value.trim()) $('#q').dispatchEvent(new Event('input'));
  }).catch(() => { $('#index-state').textContent = 'Seznama šol ni bilo mogoče naložiti. Išči po imenu ali naslovu.'; });

  // ---- Korak 2 ------------------------------------------------------------
  function choose(hit) {
    state.hit = hit; state.profile = null;
    $('#school-name').textContent = hit.name; $('#school-name-3').textContent = hit.name;
    state.eq = window.EQUIP.defaults({ est: {} });
    renderEquip(); renderFoot();
    step(2);
    $('#foot-state').textContent = 'Iščem stavbe šole …';
    state.loading = window.SCHOOL.load(hit, (m) => { $('#foot-state').textContent = m; }).then((p) => {
      if (state.hit !== hit) return p;
      state.profile = p;
      const touchedPv = state.eq.pv.touched;
      if (!touchedPv) state.eq.pv.value = Math.max(10, Math.round((p.est.pvKwp || 50) / 5) * 5);
      $('#foot-state').textContent = p.source === 'osm'
        ? `Najdenih ${p.buildings.length} stavb, približno ${fmt(p.est.floorArea)} m² in ${fmt(p.est.pupils)} učencev.`
        : 'Obrisov stavb ni bilo mogoče naložiti, zato bo šola shematska.';
      renderEquip(); renderFoot();
      return p;
    });
  }
  function renderEquip() {
    $('#equip').innerHTML = window.EQUIP.LIST.map((e) => {
      const v = state.eq[e.id];
      const num = e.kind === 'toggle' ? '' : `<label class="eq-num"><input type="number" min="1" step="${e.step || 1}" value="${v.value ?? ''}" data-num="${e.id}" ${v.on ? '' : 'disabled'} aria-label="${esc(e.name)}: ${e.unit}"><span>${e.unit}</span></label>`;
      return `<div class="eq ${v.on ? 'on' : ''}"><label class="eq-main"><input type="checkbox" data-on="${e.id}" ${v.on ? 'checked' : ''}><span class="eq-icon">${window.machineIcon(e.icon)}</span><span class="eq-text"><b>${esc(e.name)}</b><small>${esc(e.help)}</small></span></label>${num}</div>`;
    }).join('');
  }
  $('#equip').addEventListener('change', (ev) => {
    const on = ev.target.dataset.on, n = ev.target.dataset.num;
    if (on) { state.eq[on].on = ev.target.checked; renderEquip(); }
    if (n) { const v = parseFloat(ev.target.value); if (v > 0) { state.eq[n].value = v; state.eq[n].touched = true; } }
    renderFoot();
  });
  $('#equip').addEventListener('input', (ev) => { const n = ev.target.dataset.num; if (n) { const v = parseFloat(ev.target.value); if (v > 0) { state.eq[n].value = v; state.eq[n].touched = true; renderFoot(); } } });
  function renderFoot() {
    if (!state.profile) { $('#foot').innerHTML = '<div class="foot-skel"></div><div class="foot-skel"></div><div class="foot-skel"></div>'; return; }
    const s = window.EQUIP.summary(state.profile, state.eq);
    const row = (label, value, unit, cls = '') => `<div class="foot-row ${cls}"><span>${label}</span><strong>${value}<small> ${unit}</small></strong></div>`;
    $('#foot').innerHTML =
      row('Poraba elektrike', fmt(s.year / 1000), 'MWh na leto')
      + row('Iz lastnega sonca in vetra', fmt(s.selfUse / 1000), 'MWh', 'good')
      + row('Iz omrežja', fmt(s.grid / 1000), 'MWh', '')
      + `<div class="foot-big"><span>Ogljični odtis</span><strong>${fmt(s.co2 / 1000, 1)}<small> t CO₂ na leto</small></strong></div>`
      + row('Račun za elektriko', fmt(Math.max(0, s.cost), 0), '€ na leto')
      + `<div class="foot-share"><i style="width:${(100 * s.share).toFixed(0)}%"></i></div><p class="sub">${fmt(100 * s.share)} % elektrike iz lastnih virov</p>`;
  }
  $('#back-1').addEventListener('click', () => step(1));

  // ---- Korak 3 ------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  $('#build').addEventListener('click', async () => {
    step(3);
    const steps = ['Iščem obrise stavb', 'Postavljam učilnice, kuhinjo in telovadnico v obris šole', 'Dodajam naprave in pohištvo', 'Računam porabo za vsakih 15 minut dneva', 'Pripravljam 3D model'];
    const ol = $('#load-steps');
    ol.innerHTML = steps.map((s) => `<li>${s}</li>`).join('');
    const mark = (i) => { [...ol.children].forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'now' : ''; }); $('#load-bar').style.width = `${(100 * i) / steps.length}%`; };
    mark(0);
    const p = state.profile || await state.loading;
    await sleep(500); mark(1);
    const D = window.EQUIP.makeData(window.ENERGY_DATA, p, state.eq);
    const L = window.LAYOUT_GEN.make(p, state.eq, D);
    await sleep(600); mark(2);
    await sleep(500); mark(3);
    await sleep(500); mark(4);
    await sleep(450); mark(5);
    if (!L.rooms.length) console.warn('V obris ni bilo mogoče postaviti prostorov.');
    location.href = window.SCHOOL.url(state.hit, state.eq);
  });

  // Povezava z ?s=… odpre korak 2 za to šolo
  const fromUrl = window.SCHOOL.hitFromUrl(new URLSearchParams(location.search));
  if (fromUrl) choose(fromUrl);
})();
