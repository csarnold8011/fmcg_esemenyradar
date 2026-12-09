# Eseményradar 2.0 fejlesztői anyagok

Állapot: 2026. december 9. Az `index-dev.html` a 2.0 TESZT felület (1.5 + Kiinduló sablon fül), az „ÜDP 2.0 teszt” Apps Script-projekthez kötve (Kód, Kutatoi, Sablon, Hirek).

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
