![Golfingers](public/logo.svg)

3D golf v prohlížeči. Vybereš si skutečné české hřiště a hraješ jeho jamky popořadě, mezi údery jezdíš golfovým vozítkem. Bez účtů, bez denních limitů, na mobilu na výšku i na šířku.

![Osmé odpaliště v Hodkovičkách](public/img/hero.webp)

| Hřiště | Jamky | Par | Délka | Odkud jsou tvary |
| --- | --- | --- | --- | --- |
| Golf Hodkovičky, Praha | 9 | 36 | 2 824 m | OpenStreetMap včetně linií jamek, hraje se od bílých odpališť |
| Golf Hostivař, Praha | 18 | 68 | 4 379 m | OpenStreetMap včetně linií jamek, hlavní dvanáctka a po ní šestka od žlutých odpališť |
| Ypsilon Golf, Liberec | 18 | 72 | 5 745 m | obrys, voda a lesy z OpenStreetMap, vedení jamek je ruční odhad podle skórkarty |

## Spuštění

Potřebuješ Node 22.18 nebo novější.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # produkční build
npm test           # fyzika, pravidla, převod z OSM, průchod všech jamek, přesuny a zvuky
npm run typecheck
```

Na Vercel stačí repozitář naimportovat. Není potřeba žádné nastavení ani proměnné prostředí, všechny stránky jsou statické.

## Ovládání

- Tažením po obrazovce míříš, tažením nahoru a dolů zvedáš kameru.
- **Úder** spustí ukazatel síly, další ťuknutí kamkoliv ho zastaví. Značka s praporkem ukazuje sílu, která míč dostane k jamce, nebo co nejblíž k ní.
- Hůl se vybírá sama podle vzdálenosti a podkladu, šipkami ji změníš.
- Přelet nad jamkou i každý přesun k míčku jde přeskočit ťuknutím kamkoliv.
- Na klávesnici: šipky vlevo a vpravo míří (se Shiftem jemně), nahoru a dolů mění hůl, mezerník odpaluje a přeskakuje, Esc vrací k míření.

Jamka se chová jako skutečná. Pomalý míček přepadne přes hranu, rychlejší ji objede nebo se odrazí od praporku a moc rychlý jamku přeskočí.

## Data hřišť

```
data/config/<id>.json      ručně psané: výřez mapy, pořadí jamek, par, zvlnění
data/osm/<id>.geojson      stažené objekty z OpenStreetMap s původními tagy
public/courses/<id>.json   hotové hřiště, které načítá hra (vytváří skript, needituj)
```

Obnovení dat z OpenStreetMap:

```bash
npm run courses:fetch      # stáhne data přes Overpass API
npm run courses:build      # z nich složí hřiště pro hru
```

Skript zkouší tři veřejné servery po sobě. Jiný nastavíš proměnnou `OVERPASS_URL`, za proxy přidej `NODE_USE_ENV_PROXY=1`. Když Overpass neodpovídá, stejné soubory vytvoří `scripts/fetch-overture.py` z vydání [Overture Maps](https://overturemaps.org), které přebírá OpenStreetMap i s tagy. Chybí v něm ale linie jamek a bodová odpaliště.

Hodkovičky a Hostivař v repozitáři pocházejí z Overpassu, Ypsilon z Overture Maps.

Linie jamek (`golf=hole`) se berou z OSM. Podle `ref` stačí tam, kde jsou jednoznačně zakreslené všechny. Má-li klub víc okruhů nebo čáru pro každé odpaliště, určí ji v `data/config` pole `"osm"` podle názvu, třeba `"Dvanáctka (1Y)"`. Jinak platí čára z `data/config`.

Chybějící greeny, fairwaye a bunkry skript dokreslí jen u hřišť s `"layout": "estimated"`, tedy u Ypsilonu. Ten má v OSM k prosinci 2026 jen obrys, žádnou jamku.

Nové hřiště přidáš tak, že vytvoříš `data/config/<id>.json`, pustíš oba skripty a do `public/img/<id>.webp` uložíš obrázek (`scripts/render-images.mjs` ho vyfotí přímo ze hry). Popis formátu je v `src/game/course/types.ts`.

## Kde co je

```
src/game     jádro bez Reactu: svět jedné jamky, terén, fyzika míče, hole, pravidla, přesuny, zvuky, stav
src/scene    3D scéna v react-three-fiber: zem a voda, rostliny, objekty, zvířata, golfista, vozítko, kamera
src/ui       obrazovky a ovládací prvky
src/i18n     texty cs.json a en.json
tests        testy, plus stats.ts pro ladění obtížnosti (node tests/stats.ts)
```

Rozehrané kolo, nejlepší skóre a nastavení se ukládají do `localStorage` pod klíči `golfingers.*`. Data uložená pod starým názvem `odpal.*` hra při prvním spuštění převezme.

## Zvuky

Nahrávky leží v `public/sounds` a jejich seznam je v `src/game/recordings.ts`. Efekt, který v seznamu není, dopočítá `src/game/synth.ts` přímo v prohlížeči. Z nahrávek jsou odpaly všemi holemi, míček v jamce, švih, kroky a ptáci. Počítané zůstávají úder z písku, náraz do praporku, dopady, šplouchnutí, listí, motor vozítka a signály.

Vlastní nahrávku přidáš tak, že soubor uložíš do `public/sounds`, zapíšeš ho do `recordings.ts` pod název efektu a zdroj s licencí doplníš do [CREDITS.md](CREDITS.md):

```ts
splash: ["splash-1.mp3", "splash-2.mp3"],
```

## Obrázky

`node scripts/render-images.mjs http://localhost:3000` vyfotí ze spuštěné hry pozadí úvodní stránky i obrázky hřišť do `public/img`.

## Licence

Zdroje a licence zvuků, písem a dat jsou v [CREDITS.md](CREDITS.md).

Mapová data © [přispěvatelé OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL 1.0. Písma Barlow a Barlow Condensed jsou pod SIL Open Font License. Názvy hřišť slouží jen k označení místa, hra s kluby není nijak spojená.
