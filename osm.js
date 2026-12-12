/* Odprti podatki o šolah: seznam vseh šol v Sloveniji, obrisi stavb (OpenStreetMap), iskanje po naslovu.
   Najprej statične datoteke v data/ (tools/build_schools.py, tedensko v GitHub Actions), nato javni strežniki. */
window.OSM = (() => {
  'use strict';
  const ASSUME = { floorH: 3.6 };
  const sum = (a) => a.reduce((x, y) => x + (y || 0), 0);
async function getJson(url, opts = {}, ms = 25000) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...opts, signal: ctl.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(timer); }
}
async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=si&limit=6&accept-language=sl&q=${encodeURIComponent(q)}`;
  const res = await getJson(url, { headers: { Accept: 'application/json' } });
  return res.map((r) => ({ name: r.name || r.display_name.split(',')[0], label: r.display_name, lat: +r.lat, lon: +r.lon, isSchool: r.type === 'school' || r.category === 'amenity' && r.type === 'school' }))
    .sort((a, b) => b.isSchool - a.isSchool);
}
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
// Javni strežniki Overpass so pogosto preobremenjeni: poskusimo vse po vrsti, nazadnje uspešnega najprej.
let overpassFirst = 0;
async function overpass(query, ms = 25000) {
  let err;
  for (let k = 0; k < OVERPASS.length; k++) {
    const i = (overpassFirst + k) % OVERPASS.length;
    try {
      const r = await getJson(OVERPASS[i], { method: 'POST', body: `data=${encodeURIComponent(query)}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, ms);
      if (r && r.remark && /runtime error|timed out|out of memory/i.test(r.remark) && !(r.elements || []).length) throw new Error(r.remark);
      overpassFirst = i; return r;
    } catch (e) { err = e; }
  }
  throw err;
}
// Statični podatki iz repozitorija (tools/build_schools.py, tedensko v GitHub Actions).
const DATA_BASE = new URL('./data/', document.baseURI).href;
const staticJson = (path) => getJson(DATA_BASE + path, {}, 15000).catch(() => null);
function project(lat0, lon0) {
  const kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110540;
  return (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky];
}
const polyArea = (p) => Math.abs(p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
const centroid = (p) => p.reduce(([a, b], [x, y]) => [a + x / p.length, b + y / p.length], [0, 0]);
function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// OSM poligoni: zunanji obroč + luknje (notranja dvorišča). Relacije so lahko razdeljene na več kosov poti.
const samePt = (a, b) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
function assemble(ways) {
  const pool = ways.filter((w) => w && w.length > 1).map((w) => w.slice()), rings = [];
  while (pool.length) {
    let cur = pool.shift(), guard = 0;
    while (!samePt(cur[0], cur[cur.length - 1]) && guard++ < 500) {
      const end = cur[cur.length - 1];
      const i = pool.findIndex((w) => samePt(w[0], end) || samePt(w[w.length - 1], end));
      if (i < 0) break;
      let w = pool.splice(i, 1)[0]; if (!samePt(w[0], end)) w = w.reverse();
      cur = cur.concat(w.slice(1));
    }
    if (cur.length > 3 && samePt(cur[0], cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}
function polysOf(el) {
  if (el.type === 'way' && el.geometry && el.geometry.length > 3) return [{ outer: el.geometry, holes: [] }];
  if (el.type !== 'relation' || !el.members) return [];
  const outers = assemble(el.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry));
  const inners = assemble(el.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => m.geometry));
  const polys = outers.map((o) => ({ outer: o, holes: [] }));
  const ll = (r) => r.map((g) => [g.lon, g.lat]);
  for (const h of inners) { const host = polys.find((q) => inside([h[0].lon, h[0].lat], ll(q.outer))); if (host) host.holes.push(h); }
  return polys;
}
const ringsOf = (el) => polysOf(el).map((q) => q.outer);
// Stavbe šole. Deluje za vse načine vrisa v OSM:
// (1) šola je območje (way/relation) → vse stavbe znotraj njega (tudi velike kampuse, prek bbox),
// (2) šola je le točka ali naslov → najbližje šolsko območje v 300 m, sicer skupina sosednjih stavb okoli točke.
function parseElements(res, P) {
  const schools = [], blds = [], parts = [];
  const local = (ring) => { const pts = ring.map((g) => P(g.lat, g.lon)); const f = pts[0], l = pts[pts.length - 1]; if (pts.length > 3 && f[0] === l[0] && f[1] === l[1]) pts.pop(); return pts; };
  for (const el of res.elements || []) {
    const tags = el.tags || {};
    polysOf(el).forEach((q, k) => {
      const item = { pts: local(q.outer), holes: q.holes.map(local), tags, id: `${el.type}${el.id}:${k}` };
      if (tags.amenity === 'school') schools.push(item);
      if (tags.building && tags.building !== 'no') blds.push(item);
      if (tags['building:part'] && tags['building:part'] !== 'no') parts.push(item);
    });
  }
  return { schools, blds, parts };
}
const minDist = (a, b) => Math.min(...a.pts.flatMap((p) => b.pts.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
function clusterAround(blds, maxStart = 120) {
  const near = blds.filter((b) => polyArea(b.pts) > 40).map((b) => ({ b, d: inside([0, 0], b.pts) ? 0 : Math.min(...b.pts.map((p) => Math.hypot(...p))) })).sort((x, y) => x.d - y.d);
  if (!near.length || near[0].d > maxStart) return [];
  const chosen = [near[0].b];
  const isSchoolish = (b) => /school|sports_hall|gymnasium|kindergarten/.test(b.tags.building) || b.tags.amenity === 'school';
  let grew = true;
  while (grew) {
    grew = false;
    for (const { b } of near) {
      if (chosen.includes(b)) continue;
      const d = Math.min(...chosen.map((c) => minDist(b, c)));
      if (d < 6 || (isSchoolish(b) && d < 40)) { chosen.push(b); grew = true; }
    }
  }
  return chosen;
}
async function fetchBuildings(lat, lon, osm) {
  const P = project(lat, lon);
  let site = null, chosen = [], allParts = [];
  if (!osm && schoolIndex) { // zadetek po naslovu: najbližja šola s seznama (do 150 m)
    const near = schoolIndex.map((x) => [Math.hypot(...P(x.lat, x.lon)), x]).sort((a, b) => a[0] - b[0])[0];
    if (near && near[0] < 150) osm = { t: near[1].t, id: near[1].id };
  }
  const pre = osm ? await staticJson(`buildings/${osm.t}${osm.id}.json`) : null;
  if (pre && (osm.t === 'w' || osm.t === 'r')) {
    const { schools, blds, parts } = parseElements(pre, P);
    site = schools[0] || null; allParts = parts;
    chosen = site ? blds.filter((b) => inside(centroid(b.pts), site.pts) || b.id.split(':')[0] === site.id.split(':')[0]) : blds;
  } else if (pre && osm.t === 'n') {
    const { schools, blds, parts } = parseElements(pre, P);
    allParts = parts;
    const dist = (x) => (inside([0, 0], x.pts) ? 0 : Math.min(...x.pts.map((q) => Math.hypot(...q))));
    site = schools.sort((x, y) => dist(x) - dist(y)).find((x) => dist(x) < 120) || null;
    if (site) chosen = blds.filter((b) => inside(centroid(b.pts), site.pts));
    if (!chosen.length) chosen = clusterAround(blds);
  }
  if (!chosen.length && osm && (osm.t === 'w' || osm.t === 'r')) {
    const sel = osm.t === 'w' ? `way(${osm.id})` : `rel(${osm.id})`;
    const first = await overpass(`[out:json][timeout:25];${sel};out tags geom;`);
    const el = (first.elements || [])[0];
    const bb = el && el.bounds;
    if (bb) {
      const pad = 0.0003;
      const box = `(${bb.minlat - pad},${bb.minlon - pad},${bb.maxlat + pad},${bb.maxlon + pad})`;
      const res = await overpass(`[out:json][timeout:25];(way["building"]${box};relation["building"]${box};way["building:part"]${box};relation["building:part"]${box};);out tags geom;`);
      const { blds, parts } = parseElements(res, P);
      allParts = parts;
      const s0 = parseElements(first, P);
      site = s0.schools[0] || null;
      if (site) chosen = blds.filter((b) => inside(centroid(b.pts), site.pts));
      if (el.tags && el.tags.building) chosen.push(...s0.blds);
    }
  }
  if (!chosen.length) {
    const res = await overpass(`[out:json][timeout:25];
(way(around:300,${lat},${lon})["amenity"="school"];relation(around:300,${lat},${lon})["amenity"="school"];)->.s;
(way(around:250,${lat},${lon})["building"];relation(around:250,${lat},${lon})["building"];way(around:250,${lat},${lon})["building:part"];relation(around:250,${lat},${lon})["building:part"];)->.b;
(.s;.b;);out tags geom;`);
    const { schools, blds, parts } = parseElements(res, P);
    allParts = parts;
    const dist = (x) => (inside([0, 0], x.pts) ? 0 : Math.min(...x.pts.map((p) => Math.hypot(...p))));
    schools.sort((x, y) => dist(x) - dist(y));
    site = schools.find((x) => dist(x) < 120) || null;
    if (site) chosen = blds.filter((b) => inside(centroid(b.pts), site.pts) || b.tags.amenity === 'school');
    if (!chosen.length) chosen = clusterAround(blds);
  }
  const seen = new Set();
  chosen = chosen.filter((b) => !seen.has(b.id) && seen.add(b.id) && polyArea(b.pts) > 25);
  // Deli stavb (building:part) z lastnimi višinami: pripadajo stavbi, v kateri leži njihovo središče.
  const buildings = chosen.map((b) => {
    const out = toBuilding(b);
    const mine = allParts.filter((q) => q.id.split(':')[0] !== b.id.split(':')[0] && inside(centroid(q.pts), b.pts));
    if (mine.length) { out.parts = mine.map(toBuilding); out.h = Math.max(...out.parts.map((q) => q.h + (q.roof ? q.roof.h : 0))); }
    return out;
  });
  return { site: site ? site.pts : null, buildings };
}

// ---- Seznam vseh šol v Sloveniji (OSM, shranjen v brskalnik za 30 dni) ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\bp\.?\s?o\.?\s?s\b\.?/g, 'podruznicna osnovna sola ').replace(/\bo\.?\s?s\b\.?/g, 'osnovna sola ')
  .replace(/\bs\.?\s?c\b\.?/g, 'solski center ').replace(/[^a-z0-9]+/g, ' ').trim();
let schoolIndex = null;
async function loadSchoolIndex(force = false) {
  if (schoolIndex && !force) return schoolIndex;
  try {
    const c = JSON.parse(localStorage.getItem('eus-si-schools'));
    if (!force && c && c.v === 2 && Date.now() - c.at < 7 * 864e5) return (schoolIndex = c.list);
  } catch (e) { /* ni shranjeno */ }
  const pre = await staticJson('schools-si.json');
  if (pre && pre.list && pre.list.length) {
    pre.list.forEach((x) => { x.k = norm(`${x.n} ${x.a}`); });
    return (schoolIndex = pre.list);
  }
  const res = await overpass(`[out:json][timeout:90];area["ISO3166-1"="SI"][admin_level=2]->.si;(nwr["amenity"="school"](area.si););out center tags;`, 60000);
  const list = [];
  for (const el of res.elements || []) {
    const t = el.tags || {}, name = t.name || t['name:sl'] || t.official_name;
    if (!name) continue;
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (lat == null) continue;
    const street = [t['addr:street'] || t['addr:place'], t['addr:housenumber']].filter(Boolean).join(' ');
    const city = t['addr:city'] || t['addr:place'] || '';
    list.push({ t: el.type[0], id: el.id, n: name, a: [street, [t['addr:postcode'], city].filter(Boolean).join(' ')].filter(Boolean).join(', '), lat: +lat.toFixed(6), lon: +lon.toFixed(6), os: /osnovna sola|podruznicna|\bos\b/.test(norm(name)) ? 1 : 0 });
  }
  list.forEach((x) => { x.k = norm(`${x.n} ${x.a}`); });
  try { localStorage.setItem('eus-si-schools', JSON.stringify({ v: 2, at: Date.now(), list })); } catch (e) { /* prevelik ali zasebni način */ }
  return (schoolIndex = list);
}
function searchSchools(list, q, n = 8) {
  const all = norm(q).split(' ').filter(Boolean);
  if (!all.length) return [];
  // »osnovna šola« ipd. ni obvezno: podružnice so pogosto vpisane le kot »Podružnična šola X«.
  const SOFT = new Set(['osnovna', 'sola', 'podruznicna']);
  const words = all.some((w) => !SOFT.has(w)) ? all.filter((w) => !SOFT.has(w)) : all;
  const scored = [];
  for (const x of list) {
    if (!words.every((w) => x.k.includes(w))) continue;
    const nameN = norm(x.n);
    const score = words.reduce((s, w) => s + (new RegExp(`\\b${w}`).test(nameN) ? 2 : new RegExp(`\\b${w}`).test(x.k) ? 1 : 0.5), 0) + x.os;
    scored.push([score, x]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].n.length - b[1].n.length).slice(0, n).map((s) => s[1]);
}

const num = (v) => { const x = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : null; };
function toBuilding(b) {
  const t = b.tags, name = `${t.name || ''} ${t.description || ''}`.toLowerCase();
  const gym = /sports_hall|gymnasium|sports_centre/.test(`${t.building} ${t['building:part']}`) || t.leisure === 'sports_hall' || /telovadnic|dvoran/.test(name);
  const lv = num(t['building:levels']), minLv = num(t['building:min_level']);
  const levels = lv > 0 ? lv : gym ? 1 : 2;
  const shape = t['roof:shape'];
  const pitched = ['gabled', 'hipped', 'pyramidal', 'half-hipped', 'skillion'].includes(shape);
  let roofH = pitched ? num(t['roof:height']) : 0;
  if (pitched && roofH == null) { const rl = num(t['roof:levels']); roofH = rl != null ? rl * 2.6 : null; }
  const total = num(t.height);
  let wallTop = total != null && total > 2 ? total - (roofH || 0) : gym ? 8.5 : levels * ASSUME.floorH;
  const minH = num(t.min_height) ?? (minLv != null ? minLv * ASSUME.floorH : 0);
  const rd = (q) => q.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]);
  const area = polyArea(b.pts) - sum((b.holes || []).map(polyArea));
  const out = { pts: rd(b.pts), holes: (b.holes || []).map(rd), levels, h: Math.max(wallTop, minH + 2.5), minH, kind: gym ? 'gym' : 'school', area: Math.round(area), levelsKnown: lv != null || total != null };
  if (pitched) out.roof = { shape, h: roofH };
  const col = (v) => (/^#?[0-9a-f]{3,6}$|^[a-z]+$/i.test(v || '') ? v : null);
  if (col(t['building:colour'])) out.colour = t['building:colour'];
  if (col(t['roof:colour'])) out.roofColour = t['roof:colour'];
  return out;
}
function syntheticBuildings(pupils = 450) {
  const s = Math.sqrt(pupils / 450);
  const rect = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  return [
    { pts: rect(-35 * s, -7 * s, 70 * s, 14 * s), levels: 2, h: 7.2, kind: 'school' },
    { pts: rect(21 * s, 7 * s, 14 * s, 34 * s), levels: 2, h: 7.2, kind: 'school' },
    { pts: rect(-35 * s, 12 * s, 32 * s, 22 * s), levels: 1, h: 8.5, kind: 'gym' },
  ].map((b) => ({ ...b, area: Math.round(polyArea(b.pts)), levelsKnown: false }));
}

// Ocene, ki jih šola lahko prepiše.
  return { getJson, geocode, overpass, staticJson, project, polyArea, centroid, inside, fetchBuildings, syntheticBuildings, loadSchoolIndex, searchSchools, norm, getIndex: () => schoolIndex };
})();
