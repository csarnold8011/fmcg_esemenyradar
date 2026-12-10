# Eseményradar 2.0 fejlesztői anyagok

Állapot: 2026. december 10. Az `index-dev.html` a 2.0 TESZT felület (1.5 + Kiinduló sablon fül), az „ÜDP 2.0 teszt” Apps Script-projekthez kötve (Kód, Kutatoi, Sablon, Hirek, Feed, Sci).

## Háttér (Apps Script), fájlsorrend: Kód, Kutatoi, [Jovokep], Sablon, Hirek
- `src/Kod.gs`, `src/Kutatoi.gs`: az éles 1.3/1.4 kód az 1.5 átalakítással (saját kulcs, saját tér). A `build/patch_kod.py` és `build/patch_kut.py` az éles forrásból állítja elő (a 2026-12-09-i éles kódra hibátlanul ráfut).
- `src/Jovokep.gs`: az éles 1.4.1 változat, **még nincs átvezetve az 1.5-re** (láthatóság a scList/scGet-ben).
- `src/Sablon.gs`: új (2.0): kiinduló sablonok, témakörterv (`tpl_plan`, `tpl_topic` promptok, hét részes váz), kitöltött előnézet. Lap: `templates`. Config: `MODEL_TEMPLATE`, `TPL_MAX`. Az 1.4-en és az 1.5-ön is fut.

- `src/Hirek.gs`: új (2.0): Hírek és szakmai források. Prompt `news_gather` (hétrészes váz), műveletek newsMeta, newsList, newsSet, newsPreview, newsGather. Lapok: `news`, `newsruns`. Config: `MODEL_NEWS`, `NEWS_MAX_SEARCH`, `NEWS_MAX_FETCH`, `NEWS_DAYS_MAX`. A Sablon.gs után kell következnie.

## Felület
- `build/patch_tpl.py <index> [kimenet]`: a Kiinduló sablon fület illeszti be (tpl.js, tpl.html, tpl.css, tpl_modal.html).
- `build/patch_news.py <index> [kimenet]`: a Hírek és szakmai források fület illeszti be (news.js, news.html, news.css); a patch_tpl.py után fut. Az index-dev.html a kettő eredménye.

## Tesztek
- `node test/news.js`: a Hírek háttér tesztje (szűrők, dátum bizonytalan, rejtett 1-es relevancia, kétlépéses gyűjtés 10 forrás felett, jelentés, láthatóság).
- `node test/tpl.js` (SRC=a .gs-ek mappája): szimulált Apps Script, 1.4.1 és 1.5 módban is.
- `node test/server.js` (friss indítással) + `python3 test/e2e.py`: böngészős végponttól végpontig, hamis Anthropic-végponttal; ellenőrzi, hogy a hallgatói kulcs nem jut a szerverhez.

## Napi hírfolyam (Feed.gs, 2.0-dev-5)

- `src/Feed.gs` (a Hirek.gs után töltődik): ingyenes, AI nélküli gyűjtő a Google News RSS-ből. Lapok: `feed`, `feedruns`, `feedsched`. Műveletek: feedMeta, feedList, feedSet, feedCollect (kézi), feedSchedSet, feedPreview, feedRank (AI-rangsorolás a hallgató kulcsával, csak címek, webkeresés nélkül; prompt: `feed_rank`).
- Keresőkifejezések a témakörterv kereses_hu/kereses_en mezőiből; 3-nál kevesebb találatnál a kifejezést 3 leghosszabb szóra rövidíti és újrapróbálja. Időtáv: `when:Nd` (1, 2, 3, 7, 14, 30 nap). Szűrés: kizárások, időablak, ismétlődés (kiadó + normalizált cím).
- Időzítés: óránkénti `feedTick_` időzítő; egyszer a szerkesztőből kell futtatni a `feedInstallTrigger` függvényt (kikapcsolás: `feedRemoveTrigger`). Az ütemezés hallgatónként a `feedsched` lapon van, a `FEED_LAST_TICK` script property mutatja, él-e az időzítő.
- Felület: `build/feed.html|css|js`, a patch_news.py illeszti be a Hírek fülön belül (Napi hírfolyam / AI mély keresés kapcsoló).
- Tesztek: `node dev/test/feed.js`; e2e a server.js + e2e.py (RSS-mock a szerveren).
- A `Proba.gs` már nem szükséges (törölhető a telepítésből, a repóban megmarad).
- 2.0-dev-4: az AI-válogatás magyar címfordítást is ad (`ai_title_hu`); mélyolvasás (`feedDeep`, `feedDeepPreview`, prompt `feed_deep`, config `MODEL_FEED_DEEP`): találatonként megkeresi és elolvassa az eredeti cikket (web_search + web_fetch, a hallgató kulcsával), magyar összefoglaló és pontosabb relevancia; a modell által megadott URL-nek szerepelnie kell a keresési eredményekben.
- 2.0-dev-5: **Bing Hírek RSS** a Google mellett második forrás (az eredeti link a Bing átirányító url= paraméteréből, kivonat az RSS-ből); a Google Hírek linkjeit az Apps Scriptből nem lehet feloldani (429), ezért azok csak címalapúak. `feedRead`: a Bing-találatok cikkszövegének AI nélküli letöltése (szövegkinyerés, legfeljebb FEED_TEXT_MAX karakter). `feedDeep` alapból a beolvasott szövegből dolgozik webeszköz nélkül (prompt `feed_read`, MODEL_FEED_READ, Haiku); `mode:'web'` a régi, drágább webkeresés a Google-találatokhoz (prompt `feed_deep`). Új nézet: Elolvasott cikkek. A Proba2.gs (probaCikk, probaBing) ideiglenes próba.

## Tudományos források (Sci.gs, 2.0-dev-6)

- `src/Sci.gs` (a Feed.gs után töltődik): OpenAlex-keresés témakörönként. Lapok: `sci`, `sciruns`. Műveletek: sciMeta, sciList, sciSearch, sciSet, sciPreview, sciRank. Prompt: `sci_rank` (hét részes váz, zárolt JSON-kimenet). Config: `MODEL_SCI` (Haiku), `SCI_ABSTRACT_MAX`.
- **Keresés:** a témakör `openalex` kifejezéseiből (szerkeszthetők, legfeljebb 6), kifejezésenként egy kérés, a találatokat rangsor szerint váltogatva fésüli össze (azonosító és DOI szerinti ismétlés nélkül). Tételszám 20-50 (alap 25), időtáv 1-5 év, típus, szabad hozzáférés, minimum hivatkozás, nyelv, csak absztraktos. Ha az Admin fülön be van állítva OpenAlex-kulcs (Script property), a keresést mindenkinek a szerver futtatja ezzel (a kulcs nem jut a böngészőhöz). Kulcs nélkül adminnál a szerver, hallgatónál a böngésző kérdez (`{__need:{kind:"openalex"}}`, saját kulccsal, ha van). Nincs AI-költség.
- **AI-válogatás** (hallgató kulcsa, modell választható): csak az absztraktból; relevancia, magyar összefoglaló, miért fontos, kutatási cél, kérdések/hipotézisek, minta, földrajzi kör, adat és módszertan, főbb megállapítások, `nem_derul_ki`. Absztrakt nélküli cikknél a szerver kényszerűen kiüríti a mezőket és legfeljebb 3-as relevanciát enged. Egy hívásban legfeljebb 8 cikk.
- **Felület:** `build/sci.html|css|js`, a Hírek fülön a „Tudományos források” nézet. Az index-dev.html frissítése: `python3 build/refresh_index.py ../index-dev.html <régi revízió>` (a régi blokkot a git revízióból keresi meg, mert az alap-index nincs a repóban).
- **Tesztek:** `node dev/test/sci.js`; böngészős: `node dev/test/server.js` (friss indítással) + `python3 dev/test/e2e_sci.py`.
- A szerkesztett keresőkifejezések csak a munkamenetben maradnak meg (nem írják át a sablont); a futások a `sciruns` lapon naplózódnak.

## Elemzés és Kutatási terv (Elemzes.gs 2.0-dev-7, Terv.gs 2.0-dev-8)

- `src/Elemzes.gs` és `src/Terv.gs` (a Sci.gs után töltődnek). Lapok: `analyses`, `plans`, `plan_parts`. Műveletek: anMeta, anStats, anPreview, anRun, anGet, anList; plPreview, plBase, plOption, plCompare, plGet, plList. Promptok: `an_report`, `pl_base`, `pl_option`, `pl_compare` (hét részes váz). Config: `MODEL_ANALYSIS`, `MODEL_PLAN` (Sonnet).
- Az elemzés csak AI-val értékelt tételekből dolgozik (hírfolyam, tudományos cikk, opcionálisan mély keresés), a hivatkozásokat a háttér ellenőrzi. A terv három lépésben készül (váz, három opció párhuzamosan, összehasonlítás), a hívások a hallgató kulcsával a böngészőből futnak.
- **Felület:** `build/elemzes.html|css|js`, `build/terv.js`. Az index-dev.html frissítése: `python3 dev/build/patch_an.py index-dev.html` (ismételhető, BEGIN/END jelölők között cserél).
- **Tesztek:** `node dev/test/elemzes.js`; böngészős: `node dev/test/server_an.js` (friss indítással, 8788) + `python3 dev/test/e2e_elemzes.py`.

## Mélyfúrás (Melyfuras.gs 2.0-dev-9)

- `src/Melyfuras.gs` (a Sci.gs után, az Elemzes.gs előtt; teljes sorrend: Kód, Kutatoi, Sablon, Hirek, Feed, Sci, Melyfuras, Elemzes, Terv). Lap: `dives`. Műveletek: dvPreview, dvRun, dvGet, dvList. Prompt: `dv_run` (hét részes váz). Config: `MODEL_DIVE`, `DV_TEXT_MAX`.
- A hallgató 1-6 már AI-val értékelt tételt (hír, mély keresés, tudományos cikk) jelöl ki; egy modellhívás: tételenkénti kivonat és kulcsállítás, összevetés, kutatási változók, nyitott kérdések. Kapcsolóra webkeresés (csak a keresésben szereplő, nem saját oldal kerülhet a kapcsolódó források közé). A hírek szövegét a szerver AI nélkül tölti le (feedRead_).
- **Elemzés-integráció:** az elemzés alapból felhasználja a legfrissebb 5 mélyfúrást (`use_dives`): a modell kivonatot kap, a jelentés `melyfuras` pillanatképet tárol, a Kutatási terv az elemzésen át megkapja a változókat és a nyitott kérdéseket.
- **Felület:** `build/dv.html|js` (a patch_an.py illeszti be). A régi Eseményradar, Vezetői és Kutatói briefing a hallgatóknak rejtett, adminnak halvány.


## Szerver kulcs engedélyezése hallgatónak

Alapból a hallgató a saját Anthropic-kulcsával dolgozik (a böngésző hív, a szerver nem látja a kulcsot). Az Admin fül Felhasználók táblájában felhasználónként bekapcsolható a "Szerver kulcs": ilyenkor a hívások a szerveren tárolt kulccsal futnak, és a hallgató üresen hagyhatja a Kulcsaim mezőt.

- Tárolás: `users.server_key` és `users.daily_usd` oszlop (az `ensureSchema_` veszi fel, APP_VERSION emelésére fut). A kapcsoló azonnal hat, nem kell újra belépni.
- Keret: felhasználónként napi USD (üresen: `SERVER_KEY_DAILY_USD` config, alapértelmezés 1). A globális `DAILY_CAP_USD` mellette is érvényes. A költséget az `api_calls` lapon a `user` és `key=szerver` sorok adják.
- Opus csak admin vagy saját kulcs mellett választható. Ha a hallgató saját kulcsot is megad, a böngésző a `_own` jelzést küldi, és a hívás a saját kulcsával fut (a jelzés csak szűkíthet, jogot nem ad).
- Szerveroldali hívásra az Apps Script 6 perces korlátja vonatkozik.
- Tesztek: `node dev/test/serverkey.js`, `python3 dev/test/e2e_serverkey.py` (server_an.js mellett).

## Felhasználókezelés (Admin fül)

- **Letiltás / visszakapcsolás** (`users.active`): a letiltott nem léphet be, a futó munkamenete azonnal érvénytelen (`off_<név>` gyorsítótár-jelző, a belépés törli). Az anyagai megmaradnak.
- **Új jelszó**: az admin új kezdő jelszót ad (min. 10 karakter), a hibás belépések számlálója nullázódik.
- **Végleges törlés**: kétlépcsős megerősítés (a felhasználónév beírása a böngészőben, és a szerver is megköveteli a `confirm` mezőt). Törli a felhasználó összes sorát a `USER_DATA_COLS` táblákból és a megosztásait, a költségnapló (`api_calls`) megmarad. Admin és saját fiók nem kezelhető.
- Tesztek: `node dev/test/serverkey.js`, `python3 dev/test/e2e_serverkey.py`.
