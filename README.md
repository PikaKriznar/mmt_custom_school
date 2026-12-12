# Energetski utrip šole

Interaktivni energetski portal za **katerokoli šolo v Sloveniji**.

**Odpri:** https://pikakriznar.github.io/mmt_custom_school/

1. **Tvoja šola** – poišči šolo po imenu, kraju ali naslovu (seznam vseh šol iz OpenStreetMap).
2. **Kaj ima šola** – označi opremo: sončna elektrarna, baterija, kuhinja, telovadnica, računalnica, interaktivne table, prenosniki, LED, toplotna črpalka, električni avtobus, polnilnice, vetrnica. Sproti vidiš letno porabo, ogljični odtis in račun.
3. **Gradimo šolo** – iz resničnega obrisa stavb nastane 3D model s prostori, pohištvom in napravami.

Na strani šole (`sola.html`) so prikazi **Stanje zdaj**, **Dodaj in preizkusi** in **Kako deluje?**. Povezavo do šole z izbrano opremo lahko deliš (vse je v naslovu strani), z `&kiosk` pa jo prikažeš na zaslonu v avli.

## Kako deluje

| Datoteka | Vloga |
|---|---|
| `osm.js` | seznam šol, obrisi stavb (najprej `data/`, nato javni strežniki Overpass), iskanje po naslovu (Nominatim) |
| `equip.js` | oprema šole in iz nje izračunani 15-minutni podatki (splošni model iz `data.js`, prilagojen velikosti šole) |
| `layout.js` | tloris diorame: obris šole, prostori v njem, zunanje naprave, mesta za »Dodaj in preizkusi« |
| `school3d.js`, `app.js`, `lab.js` | 3D model in prikazi |
| `tools/build_schools.py` | tedensko (GitHub Actions) pripravi `data/schools-si.json` in `data/buildings/` |

Vse številke so **ocene**: poraba iz površine stavb (32 kWh/m² na leto), sonce 1150 kWh/kWp, elektrika iz omrežja 0,194 kg CO₂/kWh (povprečje Slovenije 2025, Electricity Maps). »Optimizirano« premakne kuhinjska opravila k soncu (približek, ne MILP). Prostori in naprave v modelu so izmišljeni, postavljeni pa so v resnični obris šole.

Prejšnja različica (ena generična šola, MILP, digitalni dvojček z energijsko uro) ostaja v repozitoriju [energetski-utrip-sole](https://github.com/PikaKriznar/energetski-utrip-sole) kot varnostna kopija.
