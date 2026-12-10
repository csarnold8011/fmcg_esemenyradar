# Eseményradar 2.0 fejlesztői anyagok

Állapot: 2026. december 9. Az `index-dev.html` a 2.0 TESZT felület (1.5 + Kiinduló sablon fül), az „ÜDP 2.0 teszt” Apps Script-projekthez kötve (Kód, Kutatoi, Sablon, Hirek, Feed).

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
