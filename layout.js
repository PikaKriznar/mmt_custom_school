/* Iz resničnih obrisov stavb (OSM) naredi tloris za 3D diorama:
   obris zavrtimo, da glavna stavba leži vzdolž osi x, ga pomanjšamo na velikost diorame
   in v notranjost razporedimo prostore (kuhinja, učilnice, računalnica, telovadnica, tehnika),
   zunaj pa baterijo, priključek na omrežje, opremo šole in mesta za »Dodaj in preizkusi«. */
window.LAYOUT_GEN = (() => {
  'use strict';
  const H = 4.6, FLOAT = H + 1.7, CELL = 0.5;
  const COLORS = {
    tech: ['#f7b801', '#fff0c2'], classA: ['#ff6b4a', '#ffe0d6'], classB: ['#ff9238', '#ffe8d1'],
    comp: ['#3a86ff', '#d8e8ff'], kitchen: ['#06d6a0', '#d4f8ec'], gym: ['#8338ec', '#f4c9a0'],
  };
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
  function obbAngle(pts) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      const a = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(a), s = Math.sin(a);
      const us = pts.map(([x, y]) => x * c + y * s), vs = pts.map(([x, y]) => -x * s + y * c);
      const w = Math.max(...us) - Math.min(...us), h = Math.max(...vs) - Math.min(...vs);
      if (!best || w * h < best.area) best = { area: w * h, a: w >= h ? a : a + Math.PI / 2 };
    }
    return best ? best.a : 0;
  }
  function rng(seed) { let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; }

  // Največji prazen pravokotnik v mreži (metoda histograma).
  function maxRect(free, nx, nz) {
    const hgt = new Array(nx).fill(0);
    let best = null;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) hgt[i] = free[j * nx + i] ? hgt[i] + 1 : 0;
      const st = [];
      for (let i = 0; i <= nx; i++) {
        const h = i < nx ? hgt[i] : 0;
        let start = i;
        while (st.length && st[st.length - 1][1] >= h) {
          const [si, sh] = st.pop();
          const area = sh * (i - si);
          if (sh > 0 && (!best || area > best.area)) best = { area, i0: si, i1: i, j0: j - sh + 1, j1: j + 1 };
          start = si;
        }
        st.push([start, h]);
      }
    }
    return best;
  }

  function make(profile, eq, D) {
    const R = rng(profile.id || profile.name);
    let blds = (profile.buildings || []).filter((b) => b.pts && b.pts.length > 2);
    if (!blds.length) blds = window.OSM.syntheticBuildings();
    const schoolB = blds.filter((b) => b.kind !== 'gym');
    const main = (schoolB.length ? schoolB : blds).slice().sort((a, b) => b.area - a.area)[0];
    const ang = obbAngle(main.pts), c = Math.cos(-ang), s = Math.sin(-ang);
    const rot = ([x, y]) => [x * c - y * s, -(x * s + y * c)]; // vzhod → x, sever → −z (brez zrcaljenja)
    let shells = blds.map((b) => ({ pts: b.pts.map(rot), holes: (b.holes || []).map((h) => h.map(rot)), kind: b.kind, area: b.area, levels: b.levels }));
    const all = shells.flatMap((b) => b.pts);
    const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
    const minZ = Math.min(...all.map((p) => p[1])), maxZ = Math.max(...all.map((p) => p[1]));
    const scale = Math.max(0.16, Math.min(0.75, 30 / Math.max(maxX - minX, maxZ - minZ, 1)));
    const tf = ([x, z]) => [(x - minX) * scale, (z - minZ) * scale];
    shells = shells.map((b) => ({ ...b, pts: b.pts.map(tf), holes: b.holes.map((h) => h.map(tf)) }));
    const W = (maxX - minX) * scale, Dp = (maxZ - minZ) * scale;
    const CENTER = { x: W / 2, z: Dp / 2 };

    // Mreža: v kateri stavbi je celica
    const nx = Math.ceil(W / CELL) + 1, nz = Math.ceil(Dp / CELL) + 1;
    const owner = new Int16Array(nx * nz).fill(-1);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const p = [(i + 0.5) * CELL, (j + 0.5) * CELL];
      const k = shells.findIndex((b) => inside(p, b.pts) && !b.holes.some((h) => inside(p, h)));
      owner[j * nx + i] = k;
    }
    const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? -1 : owner[j * nx + i]);
    const free = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = at(i, j);
      free[j * nx + i] = k >= 0 && at(i - 1, j) === k && at(i + 1, j) === k && at(i, j - 1) === k && at(i, j + 1) === k ? 1 : 0;
    }
    const mainIdx = blds.indexOf(main);
    const gymIdx = shells.map((b, k) => [b, k]).filter(([b]) => b.kind === 'gym').sort((a, b) => b[0].area - a[0].area).map(([, k]) => k)[0];

    const rooms = [];
    const takeRoom = (id, tw, td, onlyIdx) => {
      const mask = onlyIdx == null ? free : free.map((v, n) => (v && owner[n] === onlyIdx ? 1 : 0));
      const r = maxRect(mask, nx, nz);
      if (!r) return null;
      let w = r.i1 - r.i0, d = r.j1 - r.j0;
      const cw = Math.round(tw / CELL), cd = Math.round(td / CELL);
      if (Math.min(w, d) * CELL < 2.6) return null;
      // obrnemo, če se ciljna velikost bolje prilega
      const fit = (a, b) => Math.min(a, w) * Math.min(b, d);
      const [uw, ud] = fit(cw, cd) >= fit(cd, cw) ? [Math.min(cw, w), Math.min(cd, d)] : [Math.min(cd, w), Math.min(cw, d)];
      const i0 = r.i0, j0 = r.j0, i1 = i0 + uw, j1 = j0 + ud;
      for (let j = j0 - 1; j <= j1; j++) for (let i = i0 - 1; i <= i1; i++) if (i >= 0 && j >= 0 && i < nx && j < nz) free[j * nx + i] = 0;
      const x0 = i0 * CELL, z0 = j0 * CELL, x1 = i1 * CELL, z1 = j1 * CELL;
      const outside = (fn) => { let n = 0, out = 0; fn((i, j) => { n++; if (at(i, j) < 0) out++; }); return out / Math.max(1, n) > 0.5; };
      let sides = '';
      if (outside((f) => { for (let i = i0; i < i1; i++) f(i, j0 - 2); })) sides += 'N';
      if (outside((f) => { for (let i = i0; i < i1; i++) f(i, j1 + 1); })) sides += 'S';
      if (outside((f) => { for (let j = j0; j < j1; j++) f(i0 - 2, j); })) sides += 'W';
      if (outside((f) => { for (let j = j0; j < j1; j++) f(i1 + 1, j); })) sides += 'E';
      const room = { id, x0, z0, x1, z1, wall: COLORS[id][0], floor: COLORS[id][1], sides, panels: false };
      rooms.push(room);
      return room;
    };
    const hide = new Set(D.meta.hide || []);
    if (!hide.has('gym')) takeRoom('gym', 9, 7, gymIdx) || takeRoom('gym', 8, 6);
    for (const [id, w, d] of [['tech', 4, 4], ['kitchen', 5.5, 4.5], ['classA', 5, 4.5], ['classB', 5, 4.5], ['comp', 5, 4.5]]) if (!hide.has(id)) takeRoom(id, w, d, mainIdx) || takeRoom(id, w, d);
    for (let k = 0; k < 10; k++) if (!takeRoom(k % 2 ? 'classB' : 'classA', 5, 4.5)) break;
    const first = (id) => rooms.find((r) => r.id === id);
    const mid = (r) => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];

    // Sončni paneli na strehah prostorov, približno toliko, kot je kWp
    const kwp = eq.pv.on ? eq.pv.value : 0;
    let need = kwp * 6 * 0.9; // m² strehe
    for (const r of rooms.filter((x) => x.id !== 'tech').sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))) {
      if (need <= 0) break;
      r.panels = true; need -= ((r.x1 - r.x0) * (r.z1 - r.z0)) / (scale * scale) * 0.6;
    }

    // Zunanja mesta
    let R0 = 0; for (const b of shells) for (const [x, z] of b.pts) R0 = Math.max(R0, Math.hypot(x - CENTER.x, z - CENTER.z));
    const DISC_R = Math.max(17, R0 + 9);
    const used = [];
    const blocked = (x, z, rad) => {
      if (Math.hypot(x - CENTER.x, z - CENTER.z) > DISC_R - 2.4 - rad) return true;
      for (let a = 0; a < 12; a++) for (const f of [0, 0.5, 1]) {
        const px = x + Math.cos(a * Math.PI / 6) * rad * f, pz = z + Math.sin(a * Math.PI / 6) * rad * f;
        if (at(Math.floor(px / CELL), Math.floor(pz / CELL)) >= 0) return true;
      }
      return used.some((u) => Math.hypot(u.x - x, u.z - z) < u.rad + rad + 0.3);
    };
    const spot = (tx, tz, rad, tag) => {
      for (let r = 0; r < DISC_R * 1.6; r += 0.5) {
        const n = Math.max(1, Math.round(r * 2.2));
        const off = R() * Math.PI * 2;
        for (let k = 0; k < n; k++) {
          const a = off + (k / n) * Math.PI * 2, x = tx + Math.cos(a) * r, z = tz + Math.sin(a) * r;
          if (!blocked(x, z, rad)) { used.push({ x, z, rad, tag }); return { x: +x.toFixed(2), z: +z.toFixed(2) }; }
        }
      }
      return null;
    };
    const tech = first('tech') || rooms[0];
    const [tx, tz] = tech ? mid(tech) : [CENTER.x, CENTER.z];
    const ringPt = (a, f = 0.72) => [CENTER.x + Math.cos(a) * DISC_R * f, CENTER.z + Math.sin(a) * DISC_R * f];
    const pylon = spot(...ringPt(0.35, 0.8), 1.5, 'pylon');
    const bat = eq.battery.on ? spot(tx, tz, 2.6, 'bat') : null;

    // Oprema, ki jo šola že ima (vedno vidna)
    const fixed = [];
    const yardPt = ringPt(Math.PI * 0.6, 0.6);
    for (let i = 0; eq.ebus.on && i < Math.min(2, eq.ebus.value); i++) { const p = spot(...yardPt, 3.3, 'ebus'); if (p) fixed.push({ type: 'ebus', ...p, y: 0 }); }
    for (let i = 0; eq.ev.on && i < Math.min(4, eq.ev.value); i++) { const p = spot(...yardPt, 1.6, 'ev'); if (p) fixed.push({ type: 'ev', ...p, y: 0 }); }
    if (eq.heatpump.on) { const p = spot(tx, tz, 1.2, 'hp'); if (p) fixed.push({ type: 'heatpump', ...p, y: 0 }); }
    if (eq.wind.on) { const p = spot(...ringPt(-1.2, 0.75), 1.2, 'wind'); if (p) fixed.push({ type: 'wind', ...p, y: 0 }); }
    const yardItems = fixed.filter((f) => f.type === 'ebus' || f.type === 'ev');

    // Igrišče in drevesa
    const field = spot(...ringPt(2.4, 0.5), 4, 'field');
    const trees = [];
    const TREE_C = ['#38b000', '#ff8fab', '#70e000', '#ffd60a'];
    for (let k = 0; k < 14; k++) { const a = R() * Math.PI * 2; const p = spot(...ringPt(a, 0.55 + R() * 0.35), 1.3, 'tree'); if (p) trees.push([p.x, p.z, TREE_C[k % 4]]); }

    // Mesta za »Dodaj in preizkusi«
    const slots = {};
    const ground = (type, n, rad, near) => { slots[type] = []; for (let k = 0; k < n; k++) { const p = spot(...(near || ringPt(R() * Math.PI * 2, 0.6)), rad, `slot-${type}`); if (p) slots[type].push({ ...p, y: 0 }); } };
    const roofRooms = rooms.filter((r) => !r.panels && r.id !== 'tech').concat(rooms.filter((r) => r.panels)).slice(0, 2);
    slots.pv_roof = roofRooms.map((r) => { const [x, z] = mid(r); return { x, y: H, z }; });
    ground('carport', 2, 2.8, yardPt);
    ground('wind', 2, 1.2);
    ground('battery', 2, 1.8, [tx, tz]);
    ground('ebus', 2, 3.2, yardPt);
    ground('ev', 2, 1.4, yardPt);
    ground('heatpump', 2, 1.1, [tx, tz]);
    const compR = first('comp') || first('classA');
    slots.laptops = compR ? [-1, 0, 1].map((k) => { const [x, z] = mid(compR); return { x: x + k * 1.15, y: FLOAT, z }; }) : [];
    slots.boards = ['classA', 'classB'].map(first).filter(Boolean).map((r) => { const [x, z] = mid(r); return { x, y: FLOAT, z: z - 0.9, room: r.id }; });
    slots.led = ['classA', 'classB', 'gym', 'comp'].map(first).filter(Boolean).map((r) => { const [x, z] = mid(r); return { x, y: FLOAT, z: z + 0.9, room: r.id }; });

    // Povezave (tokovi energije)
    const entry = (() => { const m = shells[mainIdx]; const [x, z] = centroid(m.pts); const ok = inside([x, z], m.pts); return ok ? [x, z] : mid(rooms.find((r) => r.id !== 'gym') || rooms[0] || { x0: x, x1: x, z0: z, z1: z }); })();
    const E = [entry[0], 0.25, entry[1]];
    const pvRoom = rooms.find((r) => r.panels);
    const P = pvRoom ? [mid(pvRoom)[0], H + 0.5, mid(pvRoom)[1]] : null;
    const clean = (pts) => pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) > 0.05);
    const links = {};
    if (P) {
      links.pl = { color: '#eda100', pts: clean([P, [P[0], H + 0.5, E[2]], [E[0], H + 0.5, E[2]], [E[0], 1.2, E[2]]]) };
      if (bat) links.pb = { color: '#eda100', pts: clean([[P[0], H + 0.5, P[2] + 0.4], [bat.x, H + 0.5, P[2] + 0.4], [bat.x, H + 0.5, bat.z], [bat.x, 2.4, bat.z]]) };
      if (pylon) links.pe = { color: '#eda100', pts: clean([[P[0] + 0.4, H + 0.5, P[2]], [pylon.x, H + 0.5, P[2]], [pylon.x, H + 0.5, pylon.z], [pylon.x, 7.3, pylon.z]]) };
    }
    if (bat) links.bl = { color: '#1baf7a', pts: clean([[bat.x, 0.25, bat.z], [bat.x, 0.25, E[2] - 0.5], [E[0], 0.25, E[2] - 0.5]]) };
    if (pylon) links.gl = { color: '#eb6834', pts: clean([[pylon.x, 0.25, pylon.z], [pylon.x, 0.25, E[2] + 0.5], [E[0], 0.25, E[2] + 0.5]]) };
    const feeds = {};
    const T0 = tech ? [mid(tech)[0], 0.35, mid(tech)[1]] : E;
    for (const id of ['classA', 'classB', 'comp', 'kitchen', 'gym']) {
      const r = first(id); if (!r) continue;
      const [x, z] = mid(r);
      feeds[id] = clean([T0, [T0[0], 0.35, z], [x, 0.35, z]]);
    }
    if (yardItems.length) feeds.yard = clean([T0, [T0[0], 0.35, yardItems[0].z], [yardItems[0].x, 0.35, yardItems[0].z]]);
    Object.keys(feeds).forEach((k) => { if (feeds[k].length < 2) delete feeds[k]; });

    // Kuhinjske naprave v kuhinji
    const devices = {};
    const kit = first('kitchen');
    if (kit) {
      const w = kit.x1 - kit.x0, d = kit.z1 - kit.z0, sx = (w - 0.8) / 4.2, sz = (d - 0.8) / 3.8;
      const put = (id, fx, fz, bw, bd, h, col) => { devices[id] = [kit.x0 + 0.4 + fx * sx, kit.z0 + 0.4 + fz * sz, bw * Math.min(1, sx), bd * Math.min(1, sz), h, col]; };
      put('bake', 0.1, 0.2, 1.1, 1, 1.5, '#ff9f1c'); put('cook', 1.9, 0.2, 1.2, 1, 1.1, '#ef476f');
      put('dish', 0.1, 2.4, 1.1, 1, 1.1, '#118ab2'); put('cool', 3.1, 2.1, 1.1, 1.3, 1.9, '#90e0ef'); put('wash', 1.6, 2.4, 0.9, 0.9, 1.1, '#7b5cff');
    }

    // Napisi
    const ROOF_Y = H + 1.4, tagPos = {};
    for (const id of ['tech', 'classA', 'classB', 'comp', 'kitchen', 'gym']) { const r = first(id); if (r) { const [x, z] = mid(r); tagPos[id] = [x, ROOF_Y, z]; } }
    if (P) tagPos.pv = [P[0], H + 3.6, P[2]];
    tagPos.school = [E[0], 2.4, E[2] + 1.6];
    if (bat) tagPos.bat = [bat.x, 3.5, bat.z];
    if (pylon) tagPos.grid = [pylon.x, 10, pylon.z];
    if (yardItems.length) tagPos.yard = [yardItems[0].x, 3.4, yardItems[0].z];

    return { H, FLOAT, CENTER, DISC_R, scale, angle: ang, shells, rooms, devices, links, feeds, tagPos, bat, pylon, fixed, yardItems, trees, field, slots };
  }
  return { make };
})();
