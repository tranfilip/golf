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
npm test           # fyzika, pravidla, obtížnost, převod z OSM, průchod všech jamek, přesuny a zvuky
npm run typecheck
```

Na Vercel stačí repozitář naimportovat. Není potřeba žádné nastavení ani proměnné prostředí, všechny stránky jsou statické.

## Ovládání

Tažením po obrazovce míříš, tažením nahoru a dolů zvedáš kameru. Hůl vybereš v posuvném pruhu dole, tu doporučenou označuje praporek. Samotný úder má dvě fáze:

1. **Směr.** Po ťuknutí na **Úder** se zaměřovací čára rozkývá kolem zvoleného směru. Dalším ťuknutím ji zamkneš. Čím dál od středu ji zastavíš, tím víc míč uhne a zatočí, vlevo je hook, vpravo slice.
2. **Síla.** Ukazatel běží přes pásma „lehce“, „100 %“ a „přetažení“. Značka s praporkem ukazuje sílu, která míč dostane k jamce, nebo co nejblíž k ní. Přetažení přidá délku, ale až čtyřikrát zvětší chybu směru.

Čára i ukazatel se hýbou nejrychleji u driveru a dřev, pomaleji u želez a wedgí a nejpomaleji u putteru. Horší lže je zrychlí a zkrátí ránu: rough trochu, bunkr hodně. Sand wedge si s pískem poradí. Z cesty odskočí míč náhodně do strany.

Vítr se mění každou jamku a šipka vpravo nahoře ukazuje, kam fouká vzhledem k pohledu kamery. Čára s ním nepočítá. Na greenu ukazují sklon posouvající se šipky v trávě a čára naznačí jen začátek puttu.

Během letu odpočítává hra vzdálenost k jamce, po zastavení přidá i délku úderu. Přelet nad jamkou i každý přesun k míčku jde přeskočit ťuknutím kamkoliv.

Na klávesnici: šipky vlevo a vpravo míří (se Shiftem jemně), nahoru a dolů mění hůl, mezerník odpaluje, zastavuje čáru i ukazatel a přeskakuje. Esc vrací k míření, dokud směr není zamčený.

Jamka se chová jako skutečná. Pomalý míček přepadne přes hranu, rychlejší ji objede nebo přeskočí. Tyč s praporkem je pevná, míč se od ní odrazí a podle rychlosti spadne do jamky, nebo odletí pryč. Do jamky se dá trefit i přímo ze vzduchu.

## Hole

| Hůl | Let | Kutálení | | Hůl | Let | Kutálení |
| --- | --- | --- | --- | --- | --- | --- |
| Driver | 192 m | 21 m | | Železo 8 | 106 m | 7 m |
| 3-dřevo | 177 m | 19 m | | Železo 9 | 96 m | 5 m |
| 5-dřevo | 165 m | 17 m | | Pitching wedge | 84 m | 3 m |
| Hybrid | 154 m | 15 m | | Gap wedge | 71 m | 2 m |
| Železo 4 | 144 m | 14 m | | Sand wedge | 57 m | 1 m |
| Železo 5 | 135 m | 12 m | | Lob wedge | 43 m | 0 m |
| Železo 6 | 126 m | 11 m | | Putter | | podle vzdálenosti |
| Železo 7 | 116 m | 9 m | | | | |

Délky platí pro rovnou fairway bez větru. Wedge mají zpětnou rotaci a na greenu se míč může i vrátit. Výška letu, rozptyl, zatáčení a rychlost ukazatelů jsou v `src/game/clubs.ts`.

## Obtížnost

`node tests/stats.ts [hřiště] [počet kol]` nechá hřiště odehrát tři hráče, kteří se liší přesností klepnutí a čtením větru a sklonu. Při 14 kolech vychází v průměru k paru:

| Hřiště | Zkušený | Průměrný | Začátečník |
| --- | --- | --- | --- |
| Hodkovičky (9 jamek) | −2,5 | +2,9 | +14,4 |
| Hostivař | −10,5 | +0,3 | +13,7 |
| Ypsilon | −9,1 | +3,1 | +19,6 |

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
src/game     jádro bez Reactu: svět jedné jamky, terén, fyzika míče, hole, rytmus úderu, vítr, pravidla, přesuny, zvuky, stav
src/scene    3D scéna v react-three-fiber: zem a voda, míček, rostliny, objekty, zvířata, golfista, vozítko, kamera
src/ui       obrazovky a ovládací prvky
src/i18n     texty cs.json a en.json
tests        testy, plus stats.ts pro ladění obtížnosti (node tests/stats.ts)
```

Rozehrané kolo, nejlepší skóre a nastavení se ukládají do `localStorage` pod klíči `golfingers.*`. Data uložená pod starým názvem `odpal.*` hra při prvním spuštění převezme.

## Zvuky

Nahrávky leží v `public/sounds` a jejich seznam je v `src/game/recordings.ts`. Efekt, který v seznamu není, dopočítá `src/game/synth.ts` přímo v prohlížeči. Z nahrávek jsou odpaly všemi holemi, míček v jamce, švih, kroky a ptáci. Počítané zůstávají úder z písku, náraz do praporku, dopady, šplouchnutí, listí, motor vozítka, signály i fanfára s potleskem po hole in one a eaglu.

Vlastní nahrávku přidáš tak, že soubor uložíš do `public/sounds`, zapíšeš ho do `recordings.ts` pod název efektu a zdroj s licencí doplníš do [CREDITS.md](CREDITS.md):

```ts
splash: ["splash-1.mp3", "splash-2.mp3"],
```

## Obrázky

`node scripts/render-images.mjs http://localhost:3000` vyfotí ze spuštěné hry pozadí úvodní stránky i obrázky hřišť do `public/img`.

## Licence

Zdroje a licence zvuků, písem a dat jsou v [CREDITS.md](CREDITS.md).

Mapová data © [přispěvatelé OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL 1.0. Písma Barlow a Barlow Condensed jsou pod SIL Open Font License. Názvy hřišť slouží jen k označení místa, hra s kluby není nijak spojená.
