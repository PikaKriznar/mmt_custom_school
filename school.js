/* Skupno za uvodne korake in stran šole: nalaganje šole (stavbe iz OSM), ocene in shranjevanje. */
window.SCHOOL = (() => {
  'use strict';
  const PROFILE_V = 4;
  const KEY = (id) => `eu-school:${id}`;
  const sum = (a) => a.reduce((x, y) => x + (y || 0), 0);
  const get = (id) => { try { const p = JSON.parse(localStorage.getItem(KEY(id))); return p && p.v === PROFILE_V ? p : null; } catch (e) { return null; } };
  const put = (p) => { try { localStorage.setItem(KEY(p.id), JSON.stringify(p)); } catch (e) { /* zasebni način */ } };

  function estimate(buildings) {
    const floor = sum(buildings.map((b) => b.area * (b.kind === 'gym' ? 1 : b.levels || 2)));
    const roof = sum(buildings.filter((b) => b.area > 150).map((b) => b.area));
    const annual = Math.round(floor * 32 / 1000) * 1000;
    return { floorArea: Math.round(floor), pupils: Math.max(60, Math.min(1300, Math.round(floor / 11 / 10) * 10)), annualKwh: annual, pvKwp: Math.round(Math.min(roof * 0.35 / 6, annual / 1150)) };
  }
  // hit: { id, name, label, lat, lon, osm: {t, id} }
  async function load(hit, onStep = () => {}) {
    const cached = get(hit.id);
    if (cached) return cached;
    const p = { v: PROFILE_V, id: hit.id, name: hit.name, address: hit.label || '', lat: hit.lat, lon: hit.lon, osm: hit.osm || null, source: 'osm' };
    onStep('Iščem obrise stavb v OpenStreetMap …');
    try {
      const r = await window.OSM.fetchBuildings(hit.lat, hit.lon, hit.osm);
      p.buildings = r.buildings;
    } catch (e) { p.buildings = []; p.error = String(e.message || e); }
    if (!p.buildings.length) { p.buildings = window.OSM.syntheticBuildings(); p.source = 'synthetic'; }
    p.est = estimate(p.buildings);
    if (p.source === 'osm') put(p); // shematskega ne shranimo: naslednjič poskusimo znova
    return p;
  }
  const hitFromUrl = (q) => {
    const id = q.get('s'); if (!id) return null;
    const m = id.match(/^osm-([wrn])(\d+)$/);
    return { id, name: q.get('n') || 'Šola', label: q.get('a') || '', lat: +q.get('lat'), lon: +q.get('lon'), osm: m ? { t: m[1], id: +m[2] } : null };
  };
  function url(hit, eq) {
    const q = window.EQUIP.toParams(eq);
    q.set('s', hit.id); q.set('n', hit.name); if (hit.label) q.set('a', hit.label);
    q.set('lat', (+hit.lat).toFixed(6)); q.set('lon', (+hit.lon).toFixed(6));
    return `sola.html?${q.toString()}`;
  }
  return { load, estimate, hitFromUrl, url, get };
})();
