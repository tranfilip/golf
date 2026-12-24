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
| `birds.mp3` | Forest with birds and wind | Nox_Sound | [Freesound 570492](https://freesound.org/people/Nox_Sound/sounds/570492/) | mono, wind lowered, looped over 22 seconds |

The strokes and the cup come from the previews on Freesound, the licence was checked on the page of each recording. The swing, the steps and the birds were taken from the npm package `com.mavrodiev.asset-library` 1.4.0, whose notices list the sources above and the licence as checked on each Freesound page.

The stroke from sand, the pole, the landings, the splash, the rain, the leaves, the motor of the cart, the signals, the fanfare and the applause are not recordings. They are computed by `src/game/synth.ts`, which is part of this repository. `src/game/recordings.ts` explains how to replace them with files.

## Fonts

| Font | Used for | Licence |
| --- | --- | --- |
| [Outfit](https://github.com/Outfitio/Outfit-Fonts), Copyright 2021 The Outfit Project Authors | outlines of the letters in the logo and the icons (the font itself is not included) | SIL Open Font License 1.1 |
| [Barlow and Barlow Condensed](https://github.com/jpt/barlow), Copyright 2017 The Barlow Project Authors | all text, installed from `@fontsource` | SIL Open Font License 1.1 |

## Map data

Shapes of the courses © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database License 1.0. Ypsilon was taken over through [Overture Maps](https://overturemaps.org).

Holes missing in OpenStreetMap were drawn by hand over satellite pictures and matched with the lengths on public scorecards: Kynžvart, Lázně Bohdaneč, Kácov, Pyšely, Lipiny and parts of Karlštejn, Mariánské Lázně and Hluboká. Contains modified [Copernicus Sentinel](https://sentinels.copernicus.eu) data 2022–2025. The pictures themselves are not included.

## Weather

Current weather by [Open-Meteo.com](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The browser of the player asks for it, nothing of it is stored in this repository. Changes: the game turns it into one of six kinds of weather and limits the wind.

## Models and pictures

The golfer, the cart, the trees and everything else on the courses are made by code in `src/scene`. The pictures in `public/img` are taken from the game.
