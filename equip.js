/* Oprema šole (korak 2) in iz nje izračunani podatki za portal.
   Splošni model iz data.js (15-minutni šolski dan, MILP za generično šolo) prilagodimo velikosti šole in njeni opremi. */
window.EQUIP = (() => {
  'use strict';
  const T = 96, DT = 0.25;
  const CO2_PER_KWH = 0.194; // kg CO2 na kWh iz slovenskega omrežja, povprečje 2025 (Electricity Maps)
  const PRICE = 0.15;        // €/kWh, povprečna cena za javne zavode (ocena)
  const PV_YIELD = 1150;     // kWh na kWp na leto v Sloveniji (ocena)
  const SCHOOL_DAYS = 190;
  const KWH_PER_M2 = 32;

  // id, ime, ikona, vrsta vnosa (toggle | count | kw | kwh), privzeto, enota, opis
  const LIST = [
    { id: 'pv', name: 'Sončna elektrarna', icon: 'panel', kind: 'kw', unit: 'kWp', step: 5, on: false, help: 'Paneli na strehi šole.' },
    { id: 'battery', name: 'Baterijski hranilnik', icon: 'battery', kind: 'kwh', unit: 'kWh', step: 10, value: 100, on: false, help: 'Shrani sonce za kasneje.' },
    { id: 'kitchen', name: 'Šolska kuhinja', icon: 'oven', kind: 'toggle', on: true, help: 'Peka, kuhanje kosila, pomivanje.' },
    { id: 'gym', name: 'Telovadnica', icon: 'ball', kind: 'toggle', on: true, help: 'Luči, prezračevanje, tuši.' },
    { id: 'comp', name: 'Računalniška učilnica', icon: 'pc', kind: 'toggle', on: true, help: 'Računalniki in strežnik.' },
    { id: 'boards', name: 'Interaktivne table', icon: 'board', kind: 'count', unit: 'kos', value: 12, on: true, help: 'Približno 150 W med poukom.' },
    { id: 'laptops', name: 'Prenosniki za učence', icon: 'laptop', kind: 'count', unit: 'kos', value: 30, on: false, help: 'Polnjenje med poukom, 45 W.' },
    { id: 'led', name: 'LED razsvetljava', icon: 'led', kind: 'toggle', on: false, help: 'Porabi približno pol manj kot stare luči.' },
    { id: 'heatpump', name: 'Toplotna črpalka', icon: 'heatpump', kind: 'kw', unit: 'kW', step: 2, value: 12, on: false, help: 'Ogrevanje na elektriko.' },
    { id: 'ebus', name: 'Električni avtobus', icon: 'bus', kind: 'count', unit: 'kos', value: 1, on: false, help: 'Polnjenje 50 kW, 1,5 ure na dan.' },
    { id: 'ev', name: 'Polnilnice za avtomobile', icon: 'ev', kind: 'count', unit: 'kos', value: 2, on: false, help: '11 kW, 3 ure na dan vsaka.' },
    { id: 'wind', name: 'Mala vetrnica', icon: 'wind', kind: 'toggle', on: false, help: 'Do 6 kW, ko piha.' },
  ];
  const byId = Object.fromEntries(LIST.map((e) => [e.id, e]));

  function defaults(profile) {
    const est = profile.est || {};
    const eq = {};
    for (const e of LIST) eq[e.id] = { on: !!e.on, value: e.value ?? null };
    eq.pv.value = Math.max(10, Math.round((est.pvKwp || 50) / 5) * 5);
    return eq;
  }
  // Kompaktno v URL in nazaj: pv=120&battery=100&kitchen=1 ...
  function toParams(eq) {
    const p = new URLSearchParams();
    for (const e of LIST) { const v = eq[e.id]; p.set(e.id, v.on ? (e.kind === 'toggle' ? '1' : String(v.value)) : '0'); }
    return p;
  }
  function fromParams(params, profile) {
    const eq = defaults(profile);
    for (const e of LIST) {
      if (!params.has(e.id)) continue;
      const v = parseFloat(params.get(e.id));
      eq[e.id] = { on: v > 0, value: e.kind === 'toggle' ? null : v > 0 ? v : eq[e.id].value };
    }
    return eq;
  }

  const between = (a, b) => Array.from({ length: T }, (_, t) => ((t + 0.5) * DT >= a && (t + 0.5) * DT < b ? 1 : 0));
  function lessons() {
    const out = new Array(T).fill(0);
    [[8.25, 1], [9.25, 1], [10.25, 1], [11.25, 1], [12.25, 0.9], [13.25, 0.7], [14.25, 0.4]].forEach(([a, s]) => between(a, a + 0.75).forEach((v, t) => { out[t] += v * s; }));
    return out;
  }
  const heatProfile = (kw) => Array.from({ length: T }, (_, t) => { const h = (t + 0.5) * DT; return (h >= 6 && h < 9 ? 1 : h >= 9 && h < 16 ? 0.5 : 0.125) * kw; });
  const sumKwh = (a) => a.reduce((x, y) => x + y, 0) * DT;

  // Letni povzetek za korak 2 (ocena, zaokroženo)
  function summary(profile, eq) {
    const area = profile.est.floorArea;
    let year = area * KWH_PER_M2;
    if (!eq.kitchen.on) year *= 0.82;
    if (!eq.gym.on) year *= 0.9;
    if (eq.led.on) year *= 0.85;
    const L = sumKwh(lessons());
    if (eq.boards.on) year += eq.boards.value * 0.15 * L * SCHOOL_DAYS;
    if (eq.laptops.on) year += eq.laptops.value * 0.045 * L * SCHOOL_DAYS;
    if (eq.heatpump.on) year += sumKwh(heatProfile(eq.heatpump.value)) * 150;
    if (eq.ebus.on) year += eq.ebus.value * 75 * SCHOOL_DAYS;
    if (eq.ev.on) year += eq.ev.value * 33 * SCHOOL_DAYS;
    const pv = (eq.pv.on ? eq.pv.value * PV_YIELD : 0) + (eq.wind.on ? 6000 : 0);
    const selfUse = Math.min(pv, year * (eq.battery.on ? 0.55 : 0.4), pv * (eq.battery.on ? 0.9 : 0.75));
    const grid = Math.max(0, year - selfUse);
    return { year, pv, selfUse, grid, co2: grid * CO2_PER_KWH, cost: grid * PRICE - Math.max(0, pv - selfUse) * 0.05, share: year ? selfUse / year : 0 };
  }

  // ---- Podatki za portal ----------------------------------------------------
  function run(meta, pv, load, cap) {
    const rate = meta.cRate * cap, sMin = (meta.socMin / 100) * cap, sMax = (meta.socMax / 100) * cap;
    let e = 0.5 * cap, r;
    for (let k = 0; k < 30; k++) {
      const start = e;
      r = { pl: [], pb: [], pe: [], bl: [], gl: [], soc: [] };
      for (let t = 0; t < T; t++) {
        const direct = Math.min(pv[t], load[t]), surplus = pv[t] - direct, deficit = load[t] - direct;
        const ch = cap ? Math.min(surplus, rate, Math.max(0, (sMax - e) / (meta.etaCh * DT))) : 0;
        const dis = cap ? Math.min(deficit, rate, Math.max(0, (e - sMin) * meta.etaDis / DT)) : 0;
        e += ch * meta.etaCh * DT - dis * DT / meta.etaDis;
        r.pl.push(direct); r.pb.push(ch); r.pe.push(surplus - ch); r.bl.push(dis); r.gl.push(deficit - dis); r.soc.push(cap ? 100 * e / cap : 0);
      }
      if (!cap || Math.abs(e - start) < 1e-3) break;
    }
    return r;
  }
  function makeData(G, profile, eq) {
    const D = JSON.parse(JSON.stringify(G));
    const genericYear = sumKwh(G.base.map((v, t) => v + G.scenarios.sunny.byCap[100].base.series.kit[t])) * SCHOOL_DAYS + sumKwh(G.base.map(() => G.base[0])) * 175;
    const f = Math.max(0.25, Math.min(5, (profile.est.floorArea * KWH_PER_M2) / genericYear));
    const L = lessons(), hide = [];
    for (const id in D.rooms) D.rooms[id].forEach((m) => { m.arr = m.arr.map((v) => v * f * (eq.led.on && m.icon === 'lamp' ? 0.45 : 1)); });
    if (!eq.gym.on) { delete D.rooms.gym; hide.push('gym'); }
    if (!eq.comp.on) { delete D.rooms.comp; hide.push('comp'); }
    if (eq.kitchen.on) {
      D.tasks.forEach((t) => { t.power *= f; });
      D.kitchenFixed.forEach((k) => { k.arr = k.arr.map((v) => v * f * (eq.led.on && k.icon === 'lamp' ? 0.45 : 1)); });
    } else { D.tasks = []; D.kitchenFixed = []; hide.push('kitchen'); }
    const add = (room, name, icon, arr) => { (D.rooms[room] = D.rooms[room] || []).push({ name, icon, arr }); };
    if (eq.boards.on) { const per = eq.boards.value * 0.15 / 2; add('classA', `Interaktivne table (${Math.ceil(eq.boards.value / 2)})`, 'board', L.map((v) => v * per)); add('classB', `Interaktivne table (${Math.floor(eq.boards.value / 2)})`, 'board', L.map((v) => v * per)); }
    if (eq.laptops.on) add(eq.comp.on ? 'comp' : 'classA', `Polnjenje prenosnikov (${eq.laptops.value})`, 'laptop', L.map((v) => v * eq.laptops.value * 0.045));
    if (eq.heatpump.on) add('tech', `Toplotna črpalka ${eq.heatpump.value} kW`, 'heatpump', heatProfile(eq.heatpump.value));
    for (let i = 0; eq.ebus.on && i < eq.ebus.value; i++) add('yard', eq.ebus.value > 1 ? `Električni avtobus ${i + 1}` : 'Električni avtobus', 'bus', between(9.5 + i * 1.75, 11 + i * 1.75).map((v) => v * 50));
    for (let i = 0; eq.ev.on && i < eq.ev.value; i++) add('yard', `Polnilnica ${i + 1}`, 'ev', between(7.75 + (i % 4), 10.75 + (i % 4)).map((v) => v * 11));
    if (!D.rooms.yard) hide.push('yard');
    D.base = Array.from({ length: T }, (_, t) => Object.values(D.rooms).flat().reduce((x, m) => x + m.arr[t], 0));

    const kwp = eq.pv.on ? eq.pv.value : 0, cap = eq.battery.on ? eq.battery.value : 0;
    const windF = { sunny: 0.2, partly: 0.4, cloudy: 0.55 };
    for (const w in D.scenarios) {
      const sc = D.scenarios[w];
      const pv = sc.pv.map((v, t) => v * kwp / 100 + (eq.wind.on ? 6 * windF[w] * (1 + 0.4 * Math.sin(t / 7)) : 0));
      const kitOf = (starts) => Array.from({ length: T }, (_, t) => D.tasks.reduce((x, task, i) => x + (t >= starts[i] && t < starts[i] + task.dur ? task.power : 0), 0) + D.kitchenFixed.reduce((x, k) => x + k.arr[t], 0));
      const base = D.tasks.map((t) => t.s_default);
      // »Optimizirano«: vsako opravilo kuhinje premaknemo v dovoljeno okno, kjer najbolj izkoristi presežek sonca.
      const shift = base.slice();
      D.tasks.forEach((task, i) => {
        let best = shift[i], score = -Infinity;
        for (let s = task.s_min; s <= task.s_max; s++) {
          shift[i] = s;
          const load = D.base.map((v, t) => v + kitOf(shift)[t]);
          const sc2 = -load.reduce((x, l, t) => x + Math.max(0, l - pv[t]), 0);
          if (sc2 > score + 1e-6) { score = sc2; best = s; }
        }
        shift[i] = best;
      });
      const make = (starts) => {
        const kit = kitOf(starts), load = D.base.map((v, t) => v + kit[t]), r = run(D.meta, pv, load, cap);
        const grid = sumKwh(r.gl), used = sumKwh(load), prod = sumKwh(pv), exp = sumKwh(r.pe);
        const cost = r.gl.reduce((x, v, t) => x + v * (t >= 24 && t < 88 ? D.meta.priceHigh : D.meta.priceLow) * DT, 0) - exp * D.meta.feedIn;
        return { series: { ...r, kit }, starts, kpi: { self_suff: 100 * (1 - grid / used), self_cons: prod ? 100 * (1 - exp / prod) : 0, grid, export: exp, pv: prod, load: used, cost } };
      };
      sc.pv = pv;
      const b = make(base), o = make(shift);
      sc.byCap = { [cap]: { base: b, milpFixed: b, milpShift: o } };
    }
    D.meta.pvKwp = Math.max(1, kwp);
    D.meta.capacities = [cap];
    D.meta.liveCap = cap;
    D.meta.gridLimit = Math.max(D.meta.gridLimit, Math.ceil(Math.max(...D.base) * 1.6 / 10) * 10);
    D.meta.hide = hide;
    D.meta.school = { name: profile.name, address: profile.address, scale: f };
    D.meta.equipment = eq;
    return D;
  }

  return { LIST, byId, defaults, toParams, fromParams, summary, makeData, lessons, CO2_PER_KWH, PRICE, PV_YIELD };
})();
