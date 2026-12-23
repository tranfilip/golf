# Odpal

3D golf v prohlížeči. Vybereš si skutečné české hřiště a hraješ jeho jamky popořadě. Bez účtů, bez denních limitů, na mobilu na výšku i na šířku.

![Druhá jamka v Hodkovičkách](public/img/hero.webp)

| Hřiště | Jamky | Par | Délka | Odkud jsou tvary |
| --- | --- | --- | --- | --- |
| Golf Hodkovičky, Praha | 9 | 36 | 2 452 m | OpenStreetMap, odpaliště dopočítaná podle délek jamek |
| Golf Hostivař, Praha | 18 | 68 | 4 421 m | OpenStreetMap (hlavní dvanáctka a k ní šestka) |
| Ypsilon Golf, Liberec | 18 | 72 | 5 745 m | obrys, voda a lesy z OpenStreetMap, vedení jamek je ruční odhad podle skórkarty |

## Spuštění

Potřebuješ Node 22.18 nebo novější.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # produkční build
npm test           # fyzika, pravidla, převod z OSM a průchod všech jamek
npm run typecheck
```

Na Vercel stačí repozitář naimportovat. Není potřeba žádné nastavení ani proměnné prostředí, všechny stránky jsou statické.

## Ovládání

- Tažením po obrazovce míříš, tažením nahoru a dolů zvedáš kameru.
- **Úder** spustí ukazatel síly, další ťuknutí kamkoliv ho zastaví. Značka s praporkem ukazuje sílu, která míč dostane k jamce, nebo co nejblíž k ní.
- Hůl se vybírá sama podle vzdálenosti a podkladu, šipkami ji změníš.
- Na klávesnici: šipky vlevo a vpravo míří (se Shiftem jemně), nahoru a dolů mění hůl, mezerník odpaluje, Esc vrací k míření.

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

Jiný server Overpass nastavíš proměnnou `OVERPASS_URL`. Data v repozitáři pocházejí z vydání [Overture Maps](https://overturemaps.org), které přebírá OpenStreetMap i s tagy, protože při vývoji nebyl Overpass dostupný. Stejné soubory vytvoří `scripts/fetch-overture.py`.

Pokud jsou v OSM zakreslené všechny jamky (`golf=hole` s `ref` a `par`), vezme se jejich vedení odtud. Jinak platí čáry z `data/config`. Chybějící greeny, fairwaye a bunkry skript dokreslí jen u hřišť s `"layout": "estimated"`, tedy u Ypsilonu.

Nové hřiště přidáš tak, že vytvoříš `data/config/<id>.json`, pustíš oba skripty a do `public/img/<id>.webp` uložíš obrázek (`scripts/render-images.mjs` ho vyfotí přímo ze hry). Popis formátu je v `src/game/course/types.ts`.

## Kde co je

```
src/game     jádro bez Reactu: svět jedné jamky, terén, fyzika míče, hole, pravidla, stav
src/scene    3D scéna v react-three-fiber: zem a voda, stromy, objekty, kamera
src/ui       obrazovky a ovládací prvky
src/i18n     texty cs.json a en.json
tests        testy, plus stats.ts pro ladění obtížnosti (node tests/stats.ts)
```

Rozehrané kolo, nejlepší skóre a nastavení se ukládají do `localStorage` pod klíči `odpal.*`.

## Licence dat

Mapová data © [přispěvatelé OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL 1.0. Písma Barlow a Barlow Condensed jsou pod SIL Open Font License. Názvy hřišť slouží jen k označení místa, hra s kluby není nijak spojená.
