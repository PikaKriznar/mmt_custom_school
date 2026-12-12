/* Stran šole: iz povezave (šola + oprema) pripravi podatke in tloris, nato zažene portal. */
(async () => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const q = new URLSearchParams(location.search);
  const hit = window.SCHOOL.hitFromUrl(q);
  if (!hit) { location.replace('index.html'); return; }
  const status = (m) => { $('#boot-state').textContent = m; };
  if (!window.SCHOOL.get(hit.id)) window.OSM.loadSchoolIndex().catch(() => null); // za iskanje po naslovu
  const profile = await window.SCHOOL.load(hit, status);
  const eq = window.EQUIP.fromParams(q, profile);
  status('Postavljam prostore in naprave …');
  const D = window.EQUIP.makeData(window.ENERGY_DATA, profile, eq);
  window.ENERGY_DATA = D;
  window.LAYOUT = window.LAYOUT_GEN.make(profile, eq, D);
  window.SCHOOL_PROFILE = profile;

  document.title = `${profile.name} · Energetski utrip šole`;
  $('#badge-name').textContent = profile.name;
  $('#badge-note').textContent = profile.source === 'osm' ? 'resnični obris · ocenjena poraba' : 'shematski obris · ocenjena poraba';
  const edit = new URLSearchParams(q); $('#badge-edit').href = `index.html?${edit.toString()}`;
  if (!D.meta.liveCap) $('#k-soc').closest('.kpi').hidden = true;

  const load = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.body.appendChild(s); });
  await load('lab.js?v=1');
  await load('app.js?v=1');
  $('#boot').hidden = true;
})().catch((e) => {
  console.error(e);
  const el = document.querySelector('#boot-state');
  if (el) el.innerHTML = 'Šole ni bilo mogoče naložiti. <a href="index.html">Nazaj na izbiro šole</a>';
});
