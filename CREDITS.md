# Credits

Everything in this repository that comes from somebody else, and what was done with it.

## Sounds

Recordings are in `public/sounds`. All of them are published under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), so no credit is required. It is given anyway.

| File | Recording | Author | Source | Changes |
| --- | --- | --- | --- | --- |
| `swing.mp3` | Stick swung through the air | Dalesome | [Freesound 352719](https://freesound.org/people/Dalesome/sounds/352719/) | mono, low rumble removed, louder, trimmed |
| `driver-1.wav` | Driver hitting a golf ball | Scottrex05 | [Freesound 593483](https://freesound.org/people/Scottrex05/sounds/593483/) | mono, single hits cut out, low rumble removed, louder |
| `driver-2.wav` | Driving a golf ball | zolopher | [Freesound 75203](https://freesound.org/people/zolopher/sounds/75203/) | mono, single hits cut out, low rumble removed, louder |
| `iron-1.wav`, `iron-2.wav`, `wedge-1.wav` to `wedge-3.wav` | Golf ball hits, stereo | fluctuating_frequency | [Freesound 622415](https://freesound.org/people/fluctuating_frequency/sounds/622415/) | mono, single hits cut out, low rumble removed, louder |
| `iron-3.wav` | Golf ball hits | fluctuating_frequency | [Freesound 622414](https://freesound.org/people/fluctuating_frequency/sounds/622414/) | mono, single hits cut out, low rumble removed, louder |
| `putter-1.wav` to `putter-4.wav` | Putting a golf ball | 170129 | [Freesound 408260](https://freesound.org/people/170129/sounds/408260/) | mono, single hits cut out, low rumble removed, louder |
| `cup-bottom-1.wav` to `cup-bottom-3.wav`, `cup-wall-1.wav` to `cup-wall-4.wav` | Golf ball going into a hole | Scottrex05 | [Freesound 593482](https://freesound.org/people/Scottrex05/sounds/593482/) | mono, single knocks cut out, low rumble removed, louder |
| `step-1.mp3` to `step-4.mp3` | Boots on grass | Fission9 | [Freesound 521587](https://freesound.org/people/Fission9/sounds/521587/) | single steps cut out, low rumble removed |
| `bird-1.mp3` to `bird-4.mp3` | Robin song, good Quality, Forest south of France | Sacha.Julien | [Freesound 725331](https://freesound.org/people/Sacha.Julien/sounds/725331/) | mono, single phrases cut out, everything below 1.4 kHz and the hiss between the notes removed, louder |
| `bird-5.mp3`, `bird-6.mp3` | Chaffinch (ziablik) | urupin | [Freesound 122618](https://freesound.org/people/urupin/sounds/122618/) | same as above |

The strokes, the cup and the birds come from the previews on Freesound, the licence was checked on the page of each recording. The swing and the steps were taken from the npm package `com.mavrodiev.asset-library` 1.4.0, whose notices list the sources above and the licence as checked on each Freesound page.

The stroke from sand, the pole and the cloth of its flag, the landings, the splash, the rain, the wind, the leaves, the tyres, the relay and the seat of the cart, the signals, the fanfare and the applause are not recordings. They are computed by `src/game/synth.ts`, which is part of this repository. The motor of the cart is made by `src/game/cartsound.ts` while it drives. `src/game/recordings.ts` explains how to replace them with files.

## Music

The tracks are in `public/music`. All of them are published under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), checked on the page of each one on 24 December 2026.

| File | Title | Author | Source | Changes |
| --- | --- | --- | --- | --- |
| `balance.mp3` | Balance, from the album It's time for adventure vol 2 | Komiku (Loyalty Freak Music) | [OpenGameArt](https://opengameart.org/content/balance-0) | loud and quiet parts brought closer together, silence at both ends cut, 24 kHz, 72 kbit/s |
| `bluebonnet.mp3` | Bluebonnet in B Major | Kistol | [OpenGameArt](https://opengameart.org/content/bluebonnet) | silence at both ends cut, 24 kHz, 72 kbit/s |
| `forget-me-not.mp3` | Forget Me Not in F Major | Kistol | [OpenGameArt](https://opengameart.org/content/forget-me-not) | same as above, a little louder |

## Fonts

| Font | Used for | Licence |
| --- | --- | --- |
| [Outfit](https://github.com/Outfitio/Outfit-Fonts), Copyright 2021 The Outfit Project Authors | outlines of the letters in the logo and the icons (the font itself is not included) | SIL Open Font License 1.1 |
| [Barlow and Barlow Condensed](https://github.com/jpt/barlow), Copyright 2017 The Barlow Project Authors | all text, installed from `@fontsource` | SIL Open Font License 1.1 |

## Map data

Shapes of the courses © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database License 1.0. Ypsilon was taken over through [Overture Maps](https://overturemaps.org).

The ten courses outside of Czechia (St Andrews, Carnoustie, Newcastle, Ballybunion, Kinsale, Sotogrande, Te Awanga, Matauri Bay, Bandon and Paris) come from OpenStreetMap alone, coastlines included, downloaded on 24 December 2026. No other map, photograph or scorecard was used for the shapes, their heights are listed below. The courses go by the name of the place, the game has no connection with any club and shows no logo of one.

Holes missing in OpenStreetMap were drawn by hand over satellite pictures and matched with the lengths on public scorecards: Kynžvart, Lázně Bohdaneč, Kácov, Pyšely, Lipiny and parts of Karlštejn, Mariánské Lázně and Hluboká. Contains modified [Copernicus Sentinel](https://sentinels.copernicus.eu) data 2022–2025. The pictures themselves are not included.

Orthophoto of the Czech Republic (Ortofoto České republiky) © [ČÚZK](https://ags.cuzk.gov.cz/opendata/), the Czech Office for Surveying, Mapping and Cadastre, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). ČÚZK publishes it as open data, checked on its open data page and in its [terms of use](https://geoportal.cuzk.gov.cz/Dokumenty/Podminky.pdf) on 24 December 2026. It was viewed through the public WMS. Changes: shapes missing in OpenStreetMap were traced from it by hand and simplified, the bunkers with the help of a script that looks for sand. The pictures themselves are not included.

| Course | Traced from the orthophoto |
| --- | --- |
| Casa Serena, Mstětice | hole lines, greens and bunkers that OpenStreetMap lacks, one pond each |
| Beřovice, both courses | hole lines, greens, bunkers, three ponds |
| Konopiště, all three courses, Malevil | hole lines, greens, bunkers, a part of the boundary |
| Ostravice | hole lines, greens, bunkers |
| Ropice, all three courses | hole lines, greens |
| Oaks Prague | bunkers |
| Zbraslav | lines of holes 15 and 16, green of hole 15 |
| Beroun | lines of holes 7 and 10 |

The order and the pars of the traced holes were matched with the lengths on public scorecards.

Fences, walls, hedges, clubhouses, coastlines and the woods and waters in the wider country (`data/around`) are © OpenStreetMap contributors under the same licence, downloaded on 25 December 2026.

## Heights

The ground of all real courses is measured. `scripts/fetch-dem.ts` downloaded the heights on 25 December 2026 and keeps them as small grids in `data/dem`, `scripts/lib-heights.ts` fits them to the courses.

| Where | Source | Licence |
| --- | --- | --- |
| Czechia | [Digital terrain model of the 5th generation (DMR 5G)](https://ags.cuzk.gov.cz/opendata/) © ČÚZK, the bare ground scanned from the air, one height for 2 m | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), checked on the open data page and in the [terms of use](https://geoportal.cuzk.gov.cz/Dokumenty/Podminky.pdf) (section 1.2) on 25 December 2026 |
| all other countries, and the hills beyond the Czech border | [Copernicus DEM GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM), a surface model from satellites, one height for 30 m, taken from its [open data bucket](https://copernicus-dem-30m.s3.amazonaws.com/readme.html) | free licence for the general public, produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved |

Changes: the grids were cut out, thinned to 5 or 10 m around the holes and to 30 and 120 m in the country, and rounded. Noise was smoothed, woods and houses were taken off the surface model, the edges of cliffs were sharpened along the coastline, greens and tees were levelled and ponds laid flat. The organisations in charge of the Copernicus programme do not incur any liability for any use of the Copernicus WorldDEM-30.

## Weather

Current weather by [Open-Meteo.com](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The browser of the player asks for it, nothing of it is stored in this repository. Changes: the game turns it into one of six kinds of weather and limits the wind.

## Models and pictures

The golfer, the cart, the trees and everything else on the courses are made by code in `src/scene`. The pictures in `public/img` are taken from the game.
