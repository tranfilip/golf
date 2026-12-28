# Golfingers: výkonová pravidla

**Cíl: hra musí být v Safari na iPhonu i Macu stejně plynulá jako v Chrome.** Platí pro každou změnu, i když s výkonem nesouvisí (text, tlačítko, nový strom, zvuk). Když změna pravidlo porušuje, udělej ji jinak, nebo se nejdřív zeptej.

**Udržuj tenhle soubor aktuální.** Kdykoli změna zjistí nebo opraví něco nového o výkonu, plynulosti nebo kvalitě vykreslování, doplň nebo uprav pravidla v CLAUDE.md **ve stejném pull requestu**. Pravidlo, které přestalo platit, oprav nebo smaž.

Podrobnosti a důvody jsou v README v části [Plynulost](README.md#plynulost), měření v PR #58 až #67.

„Během jamky“ znamená od zmizení načítací obrazovky nebo opony až po míček v jamce: přílet, míření, bar, let, dopad, kutálení i cestu k míčku.

## Pravidla

### Paměť JavaScriptu
- V horkých cestách (míření, bar, let, dopad, kutálení, částice, stopa míčku, kamera) **nevytvářej nic**: objekty, pole, vektory, řetězce ani closures. Žádné `new`, `{}`, `[]`, spread, `map`/`filter`, `clone()` ani šablonové řetězce. Všechno předalokuj a používej znovu.
- Dotazy na terén a fyziku zapisují do pole, které dostanou (`slope`, `treesNear`, `windVector`). Dráha při míření se počítá nejvýš jednou za snímek, ne s každým pohybem prstu.
- **Data další jamky a úklid paměti jen za oponou, nikdy během hraní.** Hotová jamka čeká ve workeru (`src/game/prepare.ts`), uklízí `tidyUp` (`src/lib/heap.ts`).
- **Nová verze hry se zjišťuje, stahuje a načítá jen mimo hranou jamku:** na úvodní stránce, po dohrané jamce a za oponou (`src/lib/version.ts`). Nikdy nevolej `location.reload()` ani `registration.update()` odjinud.

### Úvodní stránka
- **Úvodní stránka nesmí vykreslovat 3D.** Žádné plátno, žádný WebGL kontext (ani na zkoušku přes `hasWebGL`) a žádný import ze `src/scene`, který by kreslil. Jediná výjimka je šatník, a ten až po otevření.
- **Náhledy hřišť jsou předem vykreslené obrázky** v `public/img/home`, fotí je `npm run previews`. K novému hřišti patří `npm run previews -- --new`, po změně vzhledu hry `npm run previews`.
- Prolnutí mění jen `opacity` na vrstvě, která už existuje. Obrázky sousedních karet visí na stránce dekódované předem (`src/ui/gallery.ts`), nová vrstva vznikne, jen když pás karet stojí.
- Pás karet se posouvá jen přes `transform` (`src/ui/useStrip.ts`). Během tahu se nesmí měnit layout ani běžet React v každém snímku. Co se mění s vybranou kartou, drží místo pořád (`visibility`, ne `display`).
- Hru připravuje předem `src/lib/early.ts`: jen kód a čísla, po kouskách a vždy až po `quiet()`. Nic z toho nesmí sáhnout na čip.

### React a stránka
- **Žádný React stav, který se mění každý snímek nebo s pohybem prstu.** Vzdálenosti a popisky zapisuj přes ref přímo do DOM (`src/ui/write.ts`), polohu jen přes `transform`.
- `Play` se při změně fáze **nesmí celá překreslit**. Fázi čte jen malá komponenta, která ji potřebuje (`useIsPhase` v `src/ui/steps.ts`).
- **Během hry žádné nové DOM elementy, vrstvy ani líně načítaný kód.** Panely, hlášky, nápovědy i písma jsou na stránce od načtení a jen se zviditelňují. Schovává třída `off`, ne odebrání z DOM ani `visibility: hidden` (Safari by vrstvu zahodilo).
- **Žádné CSS, které při změně fáze přepočítá velkou část stránky:** `:has()`, `inert` na velkých částech, univerzální selektory (`*`) u ovládání. Neviditelné části mají `data-away` a `aria-hidden`.
- **Neměř rozměry hned po ťuknutí** (`getBoundingClientRect`, `offsetWidth`…).
- Nový prvek nad scénou musí mít v Safari vlastní malou vrstvu (`[data-webkit]` v `globals.css`), nikdy vrstvu přes celou obrazovku.
- Jezdce na baru posouvá stránka, ne CSS ani Web Animations. Ťuknutí se bere z `pointerdown` přímo na prvku, ne z `click`.

### Grafický čip
- **Nic se nesmí během jamky poprvé vykreslit ani nahrát do GPU.** Nová věc musí projít předehřátím (`src/scene/warmup.ts`, `standin.ts`, `tour.ts`), i když je zatím schovaná, a kotvami (`resident.ts`). Pojmenuj ji v `parts.ts`, ať ji `?perf` umí vypsat.
- **Matice instancí a data porostu jsou na GPU od načtení** (`ledger.ts`). Za hry se posílají jen čísla viditelných kopií. LOD se přepíná bez nahrávání velkých dat.
- Pole mají od začátku místo pro nejvyšší počet, mění se jen, kolik se jich kreslí. Co se posílat musí, odchází před začátkem kreslení snímku, ne uprostřed.
- **Počet a typy světel jsou konstantní:** jedno slunce nebo měsíc se stínem, jedno světlo oblohy, mlha. Mění se jen barva a síla. Lampy a okna jsou svítící tvary, ne světla.
- **Žádná změna, která překompiluje shadery.** Přepínej přes uniformy, ne přes `defines`, nový materiál nebo `needsUpdate`. **Nové shadery během hry musí být 0.**
- Během hry se nikdy neptej WebGL (`getError`, `getParameter`, `readPixels`, `fenceSync`), stránka by čekala na čip.
- Neměň nastavení plátna: bez průhlednosti (`chip.ts`), v Safari s vlastními vzorky (`negative.ts`), nejvýš 2 body na bod stránky.

### Snímky a rozlišení
- **Každý snímek je přesně jeden krok simulace.** Vynechaný čas se nedohání ani neprůměruje.
- `requestAnimationFrame` volá za hry jen `src/game/frames.ts`. Ostatní používají `onFrame` a `frameTime()`, ne vlastní smyčku, `performance.now()` ani `Date.now()`.
- **Rozlišení se mění jen mezi jamkami, nikdy během hry.**
- Dlouhý výpočet patří do workeru, nebo se rozdělí do snímků (`think` a `ponder` v `src/game/store.ts`). To platí i pro zvuky.
- Práci z jednoho okamžiku (míček v jamce, dopad, ťuknutí na bar) rozlož do několika snímků.

### Rozpočet
- **Nové efekty, porost a vizuální změny musí projít `perf-budget.json`.** Když limit nevyjde, zlevni změnu. Limit nezvyšuj bez souhlasu a důvodu v PR.

### Výjimky, které v kódu už jsou
Nerozšiřuj je a nepřidávej další.
- `pace.ts` a `quality.ts` smí při příletu nebo cestě k míčku snížit rozlišení či kvalitu, když zařízení výrazně nestíhá. Při míření, baru, letu a kutálení nikdy.
- `ahead.ts` smí posílat příští jamku na čip po malých kusech i dvě vteřiny po zobrazení výsledku jamky, když se nehraje.

## Co jsme o Safari zjistili

Vývoj běžel bez iPhonu a Macu. **Změřeno** znamená ve WebKitu nebo Chromiu na počítači bez grafické karty, **úsudek** je nejpravděpodobnější vysvětlení logů z telefonu.

| Zjištění | Jistota | PR |
|---|---|---|
| Změna na vrstvě přes celou obrazovku ji překreslí celou, u ovládání v každém snímku | změřeno | #60 |
| Safari hlásí čas v celých milisekundách a nepravidelně pozdě. Pohyb podle něj poskakuje, rytmus proto hledá `beat.ts` | změřeno | #60 |
| Stránka ve WebKitu čeká na nakreslený snímek, dražší scéna tam proto bolí víc. Hustý rough a vysoká tráva (#52) přidaly 25 % | změřeno | #60 |
| Animace baru řízená prohlížečem jede po dotyku dál a jezdec se vrací | změřeno | #61 |
| Zvuk deště počítaný za hry zastavil stránku na 321 ms | změřeno | #61 |
| Každá rána zakládala 19 nových vrstev stránky | změřeno | #62 |
| Data poslaná uprostřed snímku (kosti golfisty) nutí čip rozdělaný obraz uložit a zase načíst | rozdělené snímky změřeny, dopad na iPhone úsudek | #62 |
| Změna velikosti plátna je drahá. Rozlišení se měnilo 26× za 9 jamek, 11× při hře | počet změřen v simulaci | #63 |
| Čip nejspíš pustí paměť, kterou asi vteřinu nikdo nepoužil. Jedno předehřátí nestačí, proto kotvy | úsudek | #64 |
| Dohánění vynechaného času průměrováním zrychlilo kameru na dalších osm snímků | změřeno | #65 |
| Safari 27.0 a 27.1 hlásí vyhlazené plátno úklidu paměti s každým snímkem (Mac asi 125 MB, iPhone 30 MB) | opakovaný úklid změřen, vliv na záseky úsudek | #65 |
| Velký úklid vyvolal odpad po načtení a asi 30 MB příští jamky, která přišla při míření | změřeno | #66 |
| Přepsání kousku pole, které čip čte, stojí v Safari novou paměť pro celé pole | podle zdrojového kódu WebKitu | #66 |
| `inert`, `:has()`, `*` a měření po ťuknutí přepočítaly při míření → bar 85 až 121 prvků, teď 25 až 32 | počty změřeny v Chromiu, zásek 171 ms na iPhonu úsudek | #67 |
| Živá 3D scéna na úvodní stránce brzdila swipování karet: déle než 20 ms trvalo 63 až 75 z 490 snímků, s obrázky 5 až 7 z 558 (Chromium, procesor zpomalený 4×) | změřeno, dopad na iPhone úsudek | #70 |
| Živá scéna přeložila většinu shaderů předem. Bez ní na ně první hra po načtení stránky čeká za načítací obrazovkou, se softwarovým kreslením o 5 až 7 s déle, když hráč předtím na úvodní stránce čekal 12 s. Při rychlém ťuknutí rozdíl není | změřeno, dopad na iPhone úsudek | #70 |
| `z-index` obrázků na pozadí přelezl přes ovládání, dokud `.backdrop` neměl `isolation: isolate` | změřeno | #70 |
| Snímek obrazovky během hry nejspíš sám způsobí zásek | úsudek | #61, #67 |

WebGPU teď ne: three.js v něm nepodporuje `ShaderMaterial` ani `onBeforeCompile`, na kterých hra stojí (#64).

## Kontrola po každé změně

### 1. Na počítači
```bash
npm run typecheck && npm test && npm run build
npm i --no-save playwright && npx playwright install chromium webkit   # jen poprvé
npm run bench
```
Benchmark musí projít v Chromiu i ve WebKitu. Na pomalém počítači můžou časové limity (`cpu`, `gap`, `tap`) přetéct i bez tvé změny: pusť pak bench i na `main` a porovnej. Počty (`late`, `ways`, `cold`, `made`, `layers`, `waits`, `contexts`) musí být vždycky 0.

> **Benchmark běží jen v simulaci, bez grafické karty, a problémy v Safari nemusí zachytit.** Splněné limity neznamenají plynulou hru na iPhonu. Vizuální změny se musí ověřit na zařízení.

### 2. Na iPhonu, u vizuálních změn i na Macu
1. Otevři hru v Safari s `?perf`, nejlépe na produkci. Lišta Vercelu v náhledech přidává vlastní záseky.
2. Zkontroluj řádek **verze**: musí to být commit, který testuješ, jinak měříš starou hru.
3. Zahraj **celou jamku bez screenshotů během hraní**. Screenshot udělej až na konci.
4. Zkontroluj:

| V přehledu | Má být |
|---|---|
| záseky nad 50 ms | žádné |
| nové shadery během hry | 0 |
| „poprvé v obraze“ pod záseky | nic |
| „nová příprava na čipu“, „nová vrstva stránky“ | nic |
| kroky hry | téměř vše ve sloupci **1**, sloupec **2+** na 0 |
| velký úklid paměti během jamky | žádný |
| rozlišení | během jamky stejné |

5. Stejnou jamku na stejném Macu porovnej v Safari a v Chromu.

### 3. V popisu PR
- Uveď výsledek `npm run bench`, nebo že neběžel a proč.
- Napiš, na čem se měřilo. Co nebylo ověřené na iPhonu, označ jako neověřené a napiš, co má člověk na zařízení vyzkoušet.
- Odděl změřené od úsudku.
- Zkontroluj, že nové poznatky jsou v CLAUDE.md.
