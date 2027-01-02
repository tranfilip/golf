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

### Účet
- **Během jamky nesmí do účtu nic odejít ani z něj přijít.** Hlídá to `gate` (`src/lib/account/gate.ts`): zamkne se, když je jamka vidět, a odemkne s míčkem v jamce. Dotazy na data při zamčení skončí a nové se odmítnou. Doběhnout smí jen rozjetá obnova přihlášení, jinak by hráče odhlásila. Každé volání Supabase proto patří přes `db` z `client.ts`, nikdy vlastním `fetch`.
- **Stahuje se jen na úvodní stránce** (`home.ts`), po dohrané jamce a za oponou se jen odesílá (`save.ts`). Co přijde, se do stránky zapíše až po `quiet()`, aby na to nečekal pás karet.
- **Knihovna Supabase (67 kB) se spouští jen přihlášenému hráči nebo při přihlašování,** vždycky přes `import()`. Do hry smí staticky jen `gate.ts`, `save.ts`, `state.ts` a `config.ts`. Před jamkou se načte za načítací obrazovkou (`warmUp`).
- **Žádné hodiny na pozadí:** `autoRefreshToken`, opakování dotazů ani Realtime během jamky nezapínej.
- Čas změny (`at`) se zapisuje do stejného záznamu jako data, ne zvlášť. Rána tak má pořád jediný zápis do `localStorage`.
- Kvalita grafiky se mezi zařízeními nepřenáší.
- **Po jamce se odesílá jen to nové:** čekající kola z `golfingers.finished`, ne celá historie. Kola z jiných zařízení se stahují jen na úvodní stránce, a to od času posledního stažení (`seen`).

### Hlášení chyb
- **Na stránce se nikdy nevolá `Sentry.init`.** Jeho výchozí integrace obalují `requestAnimationFrame`, časovače i posluchače, běžely by tedy v každém snímku. Chyby chytá `src/lib/report/trap.ts` dvěma posluchači, odesílá je klient bez integrací (`send.ts`).
- **Knihovna Sentry (27 kB) jen přes `import("./send")`, a to až když je co poslat a `gate` je otevřený.** Během jamky se chyba jen zapíše do seznamu, neběží kvůli ní ani časovač. Jinde ve hře volej `report(error, "kde")`, nic ze `@sentry/nextjs`.
- **Špatnou hodnotu `NEXT_PUBLIC_SENTRY_DSN` hlásí knihovna jen v konzoli hráče a nic neposílá** (v produkci v ní bylo doslova `DSN`). Kontroluje ji proto build (`dsn.ts`) a výstup nahrávání map se nesmí umlčet přes `silent`. Že hlášení opravdu chodí, ověř na produkci přes `?sentry-test`.
- Žádný Session Replay, breadcrumbs ani měření během hry. Rychlost se posílá u 5 % načtení z časů, které si prohlížeč zapsal sám.
- **`sendDefaultPii` od verze 11 neexistuje a výchozí nastavení sbírá všechno.** Vypíná to `dataCollection: NOTHING` (`clean.ts`), po aktualizaci knihovny zkontroluj, že nepřibylo nic dalšího.

### Statistiky a úspěchy
- **Rána po sobě za hry nechá jen čísla v předem připravených polích** (`diary.note` v `src/game/log.ts`). Text z nich vznikne až s uložením kola 160 ms po dopadu, ve stejném zápisu do `localStorage` jako kolo.
- **Celá historie se čte a zapisuje jen za načítací obrazovkou a na úvodní stránce** (`loadHistory`, `saveHistory`, `takeStock`). Dohrané kolo čeká v malém seznamu `golfingers.finished`, dokud ho `fileRounds` nepřidá k ostatním.
- **Úspěchy se po jamce jen doplní o tu jednu jamku** (`trophies.hole`, 0,7 s po míčku v jamce), nikdy se kvůli nim znovu neprochází historie. Oznámení je na stránce od načtení a ukazuje se jen u výsledku jamky.

### Úvodní stránka
- **Úvodní stránka nesmí vykreslovat 3D.** Žádné plátno, žádný WebGL kontext (ani na zkoušku přes `hasWebGL`) a žádný import ze `src/scene`, který by kreslil. Jediná výjimka je šatník, a ten až po otevření.
- **Náhledy hřišť jsou předem vykreslené obrázky:** pozadí v `public/img/home`, karty v `public/img`. Všechny fotí `npm run previews`, k novému hřišti patří záběr v `src/scene/album.ts` a `npm run previews -- --new`, po změně vzhledu hry `npm run previews`. Na náhledu je jen hřiště: žádný golfista, vozítko ani míček.
- **Náhled, který neprojde kontrolou skriptu, se neukládá a limity kontroly se nezvedají.** Vyber jiný záběr (`node scripts/find-views.mjs <id>`). Hotové obrázky projde `npm run previews -- --check`. Výsledek vždycky i prohlédni očima.
- **Pás karet posouvá prohlížeč, ne stránka:** vodorovné posouvání se `scroll-snap`. Žádná vlastní smyčka, která by ho hýbala, a žádný `preventDefault`.
- **Všechny posluchače dotyku, kolečka a posouvání jsou pasivní.** Na jediný nepasivní by Safari s každým dotykem čekalo.
- **Během swipu neběží React a nic se neměří.** Vybranou kartu hlásí `IntersectionObserver`, `data-active` se přepíše rovnou v DOM (`src/ui/useStrip.ts`). React se o ní dozví, až když pás stojí.
- **Vybraná karta je vždycky ta u levého okraje, i poslední.** Za poslední kartou je proto v `.strip ul` místo na celou šířku pásu. Bez něj mají poslední karty zarážku jinde než ostatní a rámeček se s pásem rozejde. Stránka pás srovná sama (`useStrip.ts`), jen když stojí mimo zarážku, po změně velikosti a po návratu do aplikace. Nikdy pod prstem, během dojezdu ani po posunutí trackpadem.
- **Karta drží místo a rozměry, i když není vybraná.** Zvětšuje se jen přes `transform`, tlačítko na ní se schovává přes `visibility`, ne `display`. Žádný `transition` na stínu, rámečku nebo barvě, žádný `filter` ani `backdrop-filter`.
- **Maska na levém okraji tlačítek zemí (`.pills`) je jen u odscrollovaného seznamu, na začátku žádná.** Během swipu stojí, mění se jen při odjezdu ze začátku a návratu na něj. Rozhoduje vždycky `scrollLeft` s tolerancí 4 px, nikdy poměr z `IntersectionObserver`: s ním byla maska na iPhonu zapnutá i na začátku (že za to mohl on, je úsudek, v Chromiu se to neprojevilo). Posluchač `scroll` je pasivní, jen přečte jedno číslo a do stránky píše až při změně.
- Obrázky na kartách mají přesnou velikost karty (`srcset`), dekódují se předem a nejdou přes `/_next/image`.
- **Pozadí se začne prolínat, jakmile je jasné, ke které kartě pás míří,** ne až když zastaví. Prolnutí mění jen `opacity` na vrstvě, která už existuje. Dva sousední obrázky na obě strany visí na stránce stažené a dekódované předem (`src/ui/gallery.ts`), další se stahují a věší, až když pás stojí.
- **Rozmazání za logem je hotový obrázek, ne filtr:** ke každému pozadí patří malá rozmazaná kopie (`-soft.webp`), kterou vyrábí `npm run previews` (samotné kopie `npm run previews -- --soft`). Leží ve stejné vrstvě jako ostrý obrázek a dolů mizí neměnnou maskou, takže se při prolnutí dál mění jen `opacity` jedné vrstvy. Masku neanimuj a kopii nedávej vlastní vrstvu. `backdrop-filter` by Safari počítalo v každém snímku prolnutí.
- Hru připravuje předem `src/lib/early.ts`: jen kód a čísla, po kouskách a vždy až po `quiet()`. Nic z toho nesmí sáhnout na čip.

### Soubory a mezipaměť
- **Každý soubor, který se může změnit, má v názvu otisk obsahu** (`karlstejn-wide.d2082416.webp`): náhledy, hřiště, zvuky, hudba, ikony i úvodní obrázky v `public`. Nový nebo změněný soubor ulož pod názvem bez otisku a pusť `npm run stamp`, skripty, které soubory vyrábějí, to dělají samy. Nesedící název shodí build i test.
- **Adresu souboru vždycky skládej přes `fileUrl`** (`src/lib/files.ts`), nikdy ji nepiš natvrdo ani k ní nepřidávej `?rev=`.
- **Dlouhou platnost a cache-first smí mít jen soubor s otiskem v názvu.** Ostatní (`sw.js`, `version.json`, manifest, `icon.svg`, `/og`) se pokaždé ověřují na serveru a service worker je nepodává. Nová složka v `public` patří do `STAMPED` a do pravidla v `next.config.ts`.
- **Nový service worker při aktivaci smaže všechno, co do jeho verze nepatří.** Zůstat smí jen starší hřiště, dokud se nestáhne nové, a to jen pro hraní bez připojení.

### React a stránka
- **Žádný React stav, který se mění každý snímek nebo s pohybem prstu.** Vzdálenosti a popisky zapisuj přes ref přímo do DOM (`src/ui/write.ts`), polohu jen přes `transform`.
- `Play` se při změně fáze **nesmí celá překreslit**. Fázi čte jen malá komponenta, která ji potřebuje (`useIsPhase` v `src/ui/steps.ts`).
- **Během hry žádné nové DOM elementy, vrstvy ani líně načítaný kód.** Panely, hlášky, nápovědy i písma jsou na stránce od načtení a jen se zviditelňují. Schovává třída `off`, ne odebrání z DOM ani `visibility: hidden` (Safari by vrstvu zahodilo).
- **Žádné CSS, které při změně fáze přepočítá velkou část stránky:** `:has()`, `inert` na velkých částech, univerzální selektory (`*`) u ovládání. Neviditelné části mají `data-away` a `aria-hidden`.
- **Rámeček zaměření se ukazuje jen při ovládání klávesnicí.** `src/ui/Focus.tsx` píše `data-quiet` jen na zaměřený prvek, nikdy na `html` ani `body`: přepočítala by se celá stránka. Nové pravidlo s `:focus-visible`, které něco kreslí, proto potřebuje `:where(:not([data-quiet]))`.
- **Neměř rozměry hned po ťuknutí** (`getBoundingClientRect`, `offsetWidth`…).
- Nový prvek nad scénou musí mít v Safari vlastní malou vrstvu (`[data-webkit]` v `globals.css`), nikdy vrstvu přes celou obrazovku.
- Jezdce na baru posouvá stránka, ne CSS ani Web Animations. Ťuknutí se bere z `pointerdown` přímo na prvku, ne z `click`.

### Grafický čip
- **Nic se nesmí během jamky poprvé vykreslit ani nahrát do GPU.** Nová věc musí projít předehřátím (`src/scene/warmup.ts`, `standin.ts`, `tour.ts`), i když je zatím schovaná, a kotvami (`resident.ts`). Pojmenuj ji v `parts.ts`, ať ji `?perf` umí vypsat.
- **Matice instancí a data porostu jsou na GPU od načtení** (`ledger.ts`). Za hry se posílají jen čísla viditelných kopií. LOD se přepíná bez nahrávání velkých dat.
- Pole mají od začátku místo pro nejvyšší počet, mění se jen, kolik se jich kreslí. Co se posílat musí, odchází před začátkem kreslení snímku, ne uprostřed.
- **Počet a typy světel jsou konstantní:** jedno slunce nebo měsíc se stínem, jedno světlo oblohy, mlha. Mění se jen barva a síla. Lampy a okna jsou svítící tvary, ne světla.
- **Žádná změna, která překompiluje shadery.** Přepínej přes uniformy, ne přes `defines`, nový materiál nebo `needsUpdate`. **Nové shadery během hry musí být 0.**
- **Program se překládá předem přesně v té variantě, ve které se kreslí.** Pro three.js je kreslení do textury a na plátno jiný program (`layPainter` v `baked.ts` proto nastaví texturu). Hloubkové shadery stínů `gl.compile` nezná, vznikají až vykreslením do mapy stínů: nový druh věci, která vrhá stín, patří do `sampleCasters` ve `warmup.ts`. První jamka nemusí mít všechno, co mají další.
- **Nová jamka je zakrytá (`cover`) dřív, než se může nakreslit,** tedy v `useLayoutEffect`. `useEffect` přijde pozdě a snímek mezi tím by jamku kreslil nepřipravenou.
- **Láva je větev v jediném shaderu vody, ne vlastní materiál.** O vodě a lávě rozhoduje číslo (`uMolten`, hladina nad touhle výškou je láva), stejně jako o ledu. Led, láva i voda tak mají jeden program a přechod mezi hřišti nic nepřekládá.
- **Pára, kouř i obláček po míčku v lávě jsou jedna síť s neměnnými daty** (`src/scene/Steam.tsx`). Pohyb počítá čip z času, za hry se posílají jen čísla v uniformách, žádné pole. Seznamy mají na každé jamce s lávou stejnou velikost a obláček míčku je v ní od načtení, jen neviditelný.
- **Moře mraků, ostrovy v dálce, pružné mraky, vodopády a obláček po míčku jsou jedna neprůhledná síť s jedním materiálem** (`src/scene/CloudSea.tsx`), takže se nic nepřekrývá. Data se nemění, pohyb i prohnutí mraku počítá čip z čísel v uniformách. Místa pro pružné mraky a vodopády má síť na každé jamce stejná. Kreslí se až po pevnině a před oblohou. Nový mrak nebo vodopád patří do ní, ne do průhledných částic.
- **Spodky ostrovů jsou jedna síť s existujícím materiálem staveb** (`undersides` v `terrain.ts`), visuté mosty také. Ostrov kvůli nim nesmí dostat vlastní materiál.
- Během hry se nikdy neptej WebGL (`getError`, `getParameter`, `readPixels`, `fenceSync`), stránka by čekala na čip.
- Neměň nastavení plátna: bez průhlednosti (`chip.ts`), v Safari s vlastními vzorky (`negative.ts`), nejvýš 2 body na bod stránky.

### Snímky a rozlišení
- **Každý snímek je přesně jeden krok simulace.** Vynechaný čas se nedohání ani neprůměruje.
- `requestAnimationFrame` volá za hry jen `src/game/frames.ts`. Ostatní používají `onFrame` a `frameTime()`, ne vlastní smyčku, `performance.now()` ani `Date.now()`.
- **Rozlišení se mění jen mezi jamkami, nikdy během hry.**
- **Uložený rozpočet pixelů je jen výchozí odhad.** Po každé jamce, kterou zařízení stihlo, se rozlišení vrátí o krok nahoru až na 100 % a nová hodnota se uloží. Velikost, která na této návštěvě nestačila, dostane další šanci až po 6 lehkých jamkách, pak po dvojnásobku.
- **Rozlišení se snižuje jen po opakovaném nestíhání** (`HOLE` a `DIRE` v `pace.ts`), nikdy kvůli jedné špičce. Co snímky zdrží a není to hra (měření v `?perf`, přepnutí aplikace, pauza nad 250 ms), hlásí `pace.rest()` a do měření se nepočítá.
- Dlouhý výpočet patří do workeru, nebo se rozdělí do snímků (`think` a `ponder` v `src/game/store.ts`). To platí i pro zvuky.
- Práci z jednoho okamžiku (míček v jamce, dopad, ťuknutí na bar) rozlož do několika snímků.

### Rozpočet
- **Nové efekty, porost a vizuální změny musí projít `perf-budget.json`.** Když limit nevyjde, zlevni změnu. Limit nezvyšuj bez souhlasu a důvodu v PR.
- **Golfista má nejvýš 30 000 trojúhelníků v každém oblečení** (`tests/wardrobe.test.ts`). Žena s kudrlinami má nejvíc, asi 27 700. Na golfistovi visí modely všech šesti hlav holí najednou, vidět je jen jedna, takže se každý trojúhelník na holi počítá, i když není v ruce. Hole stejného druhu proto sdílejí jednu hlavu a sklon plochy se jen natočí (`loftTurn` v `src/scene/clubheads.ts`).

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
| Pás karet posouvaný stránkou stojí, kdykoli má stránka jinou práci. Posouvaný prohlížečem jede dál | změřeno v Chromiu: když stránka při swipu půl vteřiny nic nestíhala, ukázal starý pás 0 až 1 nový snímek, nový 27 až 29. Že totéž platí v Safari, je úsudek | #71 |
| Pozadí se vyměnilo až po zastavení pásu, 160 ms čekání a stažení obrázku. Teď začne prolnutí ve stejném snímku jako výměna karty (WebKit 154 až 237 ms → 0 ms, u rychlých švihů předtím až 1,2 s) | změřeno | #71 |
| Věšení velkých obrázků dalších sousedů uprostřed swipu stálo 185 až 275 ms dekódování na osm swipů, po odložení na klid 5 až 45 ms | změřeno v Chromiu, procesor zpomalený 4× | #71 |
| Umělý posun prstem z Chromia (`Input.synthesizeScrollGesture`) posouváním v emulaci telefonu nehne a měří pak stojící stránku. Benchmark proto posílá jednotlivé dotyky | změřeno | #71 |
| Prolínání stínu, rámečku a barvy překreslovalo při každé výměně dvě karty po dobu 0,2 s. Bez něj a bez posouvání stránkou kleslo malování během osmi swipů ze 400 až 500 ms na 20 až 40 ms | součet změřen v Chromiu, podíl prolínání a dopad na iPhone úsudek | #71 |
| Obrázek na kartě ze zmenšovače `/_next/image` přišel a dekódoval se až ve chvíli, kdy karta vjela do záběru | podle kódu, prázdná karta na iPhonu úsudek | #71 |
| Dlouhé plynulé posunutí začne prohlížeč při práci pozdě. Klid delší než 110 ms proto neznamená, že pás stojí, dokud není u karty, ke které jede | změřeno | #71 |
| `z-index` obrázků na pozadí přelezl přes ovládání, dokud `.backdrop` neměl `isolation: isolate` | změřeno | #70 |
| Rozmazaná kopie za logem swipování v průměru nezdržela: 95 % snímků do 16,8 ms (WebKit 19 až 21 ms) a začátek prolnutí 17 až 33 ms jako předtím. Snímků nad 20 ms bylo v Chromiu 6 až 8 z 750 místo 2 až 7, ve WebKitu 24 a 37 z 600 místo 22 a 28 | změřeno, v Chromiu procesor zpomalený 4×, dopad na iPhone neověřený | #74 |
| Náhledy bez otisku v názvu: starý service worker podal nové stránce všechny náhledy staré (0 nových z 57 při prvním otevření po nasazení). S otiskem v názvu je hned nových 56 z 56 | změřeno v Chromiu, oprava i ve WebKitu | #72 |
| Nový service worker si mohl z mezipaměti prohlížeče (platnost hodina a den navíc) uložit starý obrázek pod značku nového, a ten by zůstal až do další změny | podle kódu | #72 |
| „Nové shadery během hry: 1“ byl hloubkový shader stínů stromů (`MeshDepthMaterial`). Vznikl při přechodu z první jamky bez stromů, které vrhají stín, na další (Matauri Bay 1 → 2), v snímku nakresleném dřív, než se scéna zakryla | změřeno ve WebKitu, že šlo o stejný shader i na iPhonu a Macu, je úsudek | #79 |
| Přepínače v `?perf` samy přeloží shadery: „vyhlazení hran“ 1, „barevné ladění“ 30. Do počtu pozdních se proto nepočítají | změřeno | #79 |
| Rozlišení 88 % je nejmenší povolená velikost střední kvality na Applu (1,5 z 1,75). Nahoru vedly až dvě jamky po sobě s nejvýš 3 % pomalých měření při jedné návštěvě a dolů stačily dvě vteřiny zdržení | podle kódu a testů, konkrétní příčina na zařízení úsudek | #79 |
| Klient Supabase si ve výchozím nastavení každých 30 s hlídá platnost přihlášení a neúspěšné dotazy sám opakuje, tedy i uprostřed jamky. Obojí je vypnuté. V zahraném konci kola odešlo všechno až 1,5 s po míčku v jamce, během jamky nic | výchozí nastavení podle kódu knihovny, průběh změřen v Chromiu s napodobeninou Supabase, na iPhonu neověřeno | #81 |
| 500 kol na 18 jamek se zápisem ran má 384 kB. Na počítači se přečte asi za 1 ms, ale projít je kvůli úspěchům trvá 6 až 25 ms a statistiky 5 až 16 ms, nejdéle poprvé. Čtení čísel přes `parseInt(slice())` stálo čtyřikrát víc. Proto jen tam, kde se nehraje. Pět čekajících kol má 4 kB | změřeno v Node na počítači, dopad na iPhone neověřený | statistiky |
| Hlášení chyb: bez chyby se knihovna Sentry nestáhne, chyba uprostřed jamky neposlala nic a odešla až po ní, `requestAnimationFrame` a `setTimeout` zůstaly původní | změřeno v Chromiu s napodobeninou Sentry, na iPhonu neověřeno | Sentry |
| Poslední karta stála 58 bodů od levého okraje a při pomalém tažení zpátky měla rámeček, i když byla 177 bodů daleko: čára `IntersectionObserver` a nejbližší zarážka se na konci pásu neshodly. S místem za poslední kartou 0. Plynulost swipování stejná (Chromium 1 a 1 snímek nad 20 ms ze 758, WebKit 18 a 18 z 596) | změřeno v Chromiu i ve WebKitu, na iPhonu neověřeno | pás karet |
| Změna velikosti okna posunula výběr na jinou kartu (52 → 49 v Chromiu, 51 ve WebKitu) | změřeno, že za to může vlastní srovnání pásu prohlížečem, je úsudek | pás karet |
| Pára a láva na Sopce: nové shadery 0, pozdní příprava čipu 0, nová paměť polí 0, na jamkách 4, 5, 7 a 8 nejvýš 93 volání a 454 tisíc trojúhelníků. Průhledných obláčků je najednou až 49 a na 8. jamce jsou vidět blízko | změřeno v Chromiu bez grafické karty, cena překreslování průhledných obláčků na iPhonu neověřená | #97 |
| Nebeské ostrovy, všech devět jamek ve vysoké kvalitě i přechody mezi nimi: nejvýš 100 volání a 489 tisíc trojúhelníků, nové shadery 0, pozdní příprava čipu 0, nová paměť polí 0. Mraky zabírají až polovinu obrazu a na každý jejich bod se počítá osm sinů, cena na čipu iPhonu je neověřená | změřeno v Chromiu bez grafické karty, cena na iPhonu neověřená | Nebeské ostrovy |
| Míček pod visutým mostem uvázl těsně pod mraky a výpočet rány nikdy neskončil. Ve hře by rána nedoběhla a `playOut` by zablokoval stránku. Každá smyčka `while (!sim.done)` spoléhá na to, že rána skončí, proto nový druh pohybu míčku potřebuje test, který ji pustí odevšad | změřeno v testu | Nebeské ostrovy |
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
| nové shadery během hry | 0, jinak je pod grafem řádek `shader:` s názvem, fází hry a časem |
| „poprvé v obraze“ pod záseky | nic |
| „nová příprava na čipu“, „nová vrstva stránky“ | nic |
| kroky hry | téměř vše ve sloupci **1**, sloupec **2+** na 0 |
| velký úklid paměti během jamky | žádný |
| rozlišení | během jamky stejné |

5. Stejnou jamku na stejném Macu porovnej v Safari a v Chromu.
6. Po změně úvodní stránky projeď karty prstem na iPhonu a dvěma prsty na trackpadu, pomalu i rychlým švihem. Pás nesmí cuknout a pozadí se musí začít měnit ještě během pohybu.

### 3. V popisu PR
- Uveď výsledek `npm run bench`, nebo že neběžel a proč.
- Napiš, na čem se měřilo. Co nebylo ověřené na iPhonu, označ jako neověřené a napiš, co má člověk na zařízení vyzkoušet.
- Odděl změřené od úsudku.
- Zkontroluj, že nové poznatky jsou v CLAUDE.md.
