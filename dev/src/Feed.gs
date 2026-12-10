/**
 * Eseményradar 2.0: napi hírfolyam (külön fájl: Feed.gs, a Hirek.gs UTÁN)
 *
 * Ingyenes hír- és eseménygyűjtő, AI nélkül: a sablon témaköreinek keresőkifejezéseivel lekéri a Google News RSS-t
 * (állítható időtávval), kiszűri a kizárásokat és az ismétléseket, kulcsszavakkal előpontozza a találatokat, és a `feed` lapra menti.
 * Kézzel és időzítve is indítható. Az AI csak igény szerint, a hallgató saját kulcsával rangsorolja a jelölteket (cím alapján, webkeresés nélkül).
 *
 * Az időzítés: a `feedTick_` óránként fut (időzítő), és az engedélyezett ütemezések szerint gyűjt. Az időzítőt egyszer kell
 * bekapcsolni a szerkesztőből: futtasd a `feedInstallTrigger` függvényt (a kikapcsolás: `feedRemoveTrigger`).
 */

if (typeof PROMPTS.news_gather === 'undefined') throw new Error('A Feed fájlnak a Hirek fájl után kell következnie (a szerkesztőben húzd lejjebb).');

APP_VERSION = '2.0-dev-5';

SCHEMA.feed = ['feed_id', 'tpl_id', 'owner', 'topic_id', 'topic_name', 'title', 'source_name', 'domain', 'url', 'published', 'lang', 'query', 'score',
  'ai_rel', 'ai_reason', 'ai_why', 'ai_at', 'status', 'run_id', 'found_at',
  'ai_title_hu', 'deep_ok', 'deep_url', 'deep_summary', 'deep_at', 'deep_fulltext',
  'src', 'snippet', 'text_ok', 'text', 'text_at', 'text_note'];
SCHEMA.feedruns = ['run_id', 'tpl_id', 'owner', 'started_at', 'trigger', 'days', 'topics', 'queries', 'fetched', 'added', 'dup', 'excluded', 'errors', 'ms', 'note', 'detail_json'];
SCHEMA.feedsched = ['owner', 'enabled', 'freq', 'weekday', 'hour', 'days', 'last_run', 'updated_at'];

CONFIG_V13.push(
  { key: 'MODEL_FEED', value: 'claude-haiku-5-5', note: 'Hírfolyam: az AI-rangsorolás alapértelmezett modellje (csak címeket kap, ezért a Haiku is jó)' },
  { key: 'MODEL_FEED_READ', value: 'claude-haiku-5-5', note: 'Hírfolyam: az elolvasás (a beolvasott cikkszöveg összefoglalása) alapértelmezett modellje; nem használ webeszközt' },
  { key: 'MODEL_FEED_DEEP', value: 'claude-sonnet-5-5', note: 'Hírfolyam: a mélyolvasás alapértelmezett modellje (webkeresést és oldalletöltést használ)' },
  { key: 'FEED_MAX_QUERIES', value: 6, note: 'Hírfolyam: legfeljebb ennyi keresőkifejezés témakörönként' },
  { key: 'FEED_MAX_PER_TOPIC_RUN', value: 40, note: 'Hírfolyam: egy futásban témakörönként legfeljebb ennyi új találat kerül mentésre' },
  { key: 'FEED_TEXT_MAX', value: 6000, note: 'Hírfolyam: egy cikkből legfeljebb ennyi karaktert tárol és ad a modellnek' },
  { key: 'FEED_DAYS_MAX', value: 30, note: 'Hírfolyam: a legnagyobb időtáv napokban' }
);

var FEED_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
var FEED_SPARSE = 3;       // ennél kevesebb találatnál a rövidített kifejezéssel újrapróbálja
var FEED_RANK_MAX = 60;
var FEED_RANK_DEFAULT = 40;

/* =========================================================================
 * Prompt: AI-rangsorolás (csak címek alapján)
 * ========================================================================= */

PROMPTS.feed_rank = {
  name: 'Hírfolyam: AI-rangsorolás',
  where: 'Hírek oldal, Napi hírfolyam: a begyűjtött cikkcímeket relevancia szerint értékeli a hallgató doktori témája szempontjából. Nem keres a weben, csak a megadott címekből, kiadókból és dátumokból dolgozik.',
  vars: tplVars_({
    temakor_nev: 'a témakör neve', temakor_leiras: 'a témakör körülírása', temakor_kapcsolat: 'a témakör kapcsolata a doktori témához',
    kizarasok_tema: 'a témakör saját kizárásai', jeloltek: 'az értékelendő találatok (azonosító | cím | kiadó | dátum)', darab: 'a találatok száma'
  }),
  sample: tplSample_({
    temakor_nev: 'Keresletervezési szoftverpiac és szolgáltatói lépések', temakor_leiras: 'Szolgáltatói bejelentések, felvásárlások.', temakor_kapcsolat: 'A piaci szereplők lépései a bevezetési döntéseket befolyásolják.',
    kizarasok_tema: 'értékesítési előrejelzés (CRM)', darab: '2',
    jeloltek: 'F1 | UNFI kiterjeszti az AI-t a beszállítókra | Distribution Strategy | 2026-12-08\nF2 | Munkaerő-tervezés idősoros modellel | Salesforce | 2026-12-09'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási hírszűrő vagy. Egy gyakorló vezető doktori kutatásához és szakmai munkájához értékeled a hírcímeket: mennyire hasznosak neki. Magyarul írsz. Csak a megadott adatokból dolgozol, nem keresel a weben, és nem találsz ki a címben nem szereplő tényeket.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'user',
      req: ['temakor_nev', 'jeloltek'],
      help: 'A témakör adatai a témakörtervből, a jelöltek a hírfolyamból (azonosító, cím, kiadó, dátum).',
      text: [
        'Feladat: értékeld a következő {{darab}} hírcímet a(z) {{temakor_nev}} témakör szempontjából.',
        'Körülírás: {{temakor_leiras}}',
        'Miért fontos a hallgatónak: {{temakor_kapcsolat}}',
        '',
        'Jelöltek (azonosító | cím | kiadó | dátum):',
        '{{jeloltek}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Relevancia: 5 = közvetlenül a doktori témához és a témakörhöz szól, és új tudást ad; 3 = kapcsolódik, de általánosabb vagy bizonytalan; 1 = nem ehhez a témához tartozik.',
        'Csak a cím, a kiadó és a dátum áll rendelkezésedre. Ha a cím témába vág, de a tartalom nem derül ki belőle, adj 3-4 értéket (ne büntesd a bizonytalanságot), és az indokban jelezd, hogy mélyolvasásra érdemes. Alacsony (1-2) értéket csak akkor adj, ha a cím nyilvánvalóan nem ehhez a témához tartozik. Az indokban mindig írd le, hogy csak a cím alapján értékelsz.',
        'A forrástípus is számít: elsődleges forrás (hatóság, vállalat, kutatóintézet) értékesebb, mint egy átvett hír; a reklám jellegű vagy szponzorált tartalom legfeljebb 2.',
        'Az indok 1 mondat. A "miért fontos" 1 mondat a hallgató szerepe és doktori témája szempontjából; ha 1-2 a relevancia, hagyd üresen.',
        'Minden megadott azonosítóra adj értékelést, az azonosítókat változtatás nélkül másold.',
        'Minden nem magyar nyelvű címhez adj természetes, pontos magyar fordítást (cim_hu). Magyar nyelvű címnél a cim_hu legyen üres. Ne egészítsd ki a címet olyan információval, ami nincs benne.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Az ilyen témájú címet 1-es relevanciával értékeld.',
        'A témakör saját kizárásai: {{kizarasok_tema}}.'
      ].join('\n') },
    { id: 'kimenet', label: '6. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az értékelés elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"ertekelesek":[{"id":string,"cim_hu":string (magyar fordítás, magyar címnél üres),"relevancia":1|2|3|4|5,"indok":string (1 mondat),"miert_fontos":string (1 mondat, 1-2 relevanciánál üres)}],"megjegyzes":string (1 mondat, elhagyható)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('feed_rank');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.feedMeta = function (t, a) { return feedMeta_(t, a); };
ACTIONS.feedList = function (t, a) { return feedList_(t, a); };
ACTIONS.feedSet = function (t, a) { return feedSet_(t, a); };
ACTIONS.feedCollect = function (t, a) { return feedCollectAction_(t, a); };
ACTIONS.feedSchedSet = function (t, a) { return feedSchedSet_(t, a); };
ACTIONS.feedPreview = function (t, a) { return feedPreview_(t, a); };
ACTIONS.feedRank = function (t, a) { return feedRank_(t, a); };
ACTIONS.feedRead = function (t, a) { return feedRead_(t, a); };
ACTIONS.feedDeep = function (t, a) { return feedDeep_(t, a); };
ACTIONS.feedDeepPreview = function (t, a) { return feedDeepPreview_(t, a); };

function feedDays_(ss, v) {
  var max = Math.max(1, Number(cfgVal_(ss, 'FEED_DAYS_MAX', 30)) || 30);
  var n = Math.round(Number(v));
  return Math.max(1, Math.min(max, isFinite(n) && n > 0 ? n : 7));
}

function feedNow_() {
  var d = new Date();
  return { date: Utilities.formatDate(d, 'Europe/Budapest', 'yyyy-MM-dd'), hour: Number(Utilities.formatDate(d, 'Europe/Budapest', 'H')),
           weekday: Number(Utilities.formatDate(d, 'Europe/Budapest', 'u')) };
}

/* ---- Keresőkifejezések ---- */

/** A témakör kifejezései a sablon nyelvei szerint, legfeljebb `max` darab, a két nyelv felváltva. */
function feedQueries_(f, topic, max) {
  var langs = f.nyelvek && f.nyelvek.length ? f.nyelvek : ['hu', 'en'];
  var hu = langs.indexOf('hu') >= 0 ? (topic.kereses_hu || []) : [];
  var en = (langs.indexOf('en') >= 0 || langs.indexOf('de') >= 0 || !hu.length) ? (topic.kereses_en || []) : [];
  if (!hu.length && !en.length) { hu = topic.kereses_hu || []; en = topic.kereses_en || []; }
  var out = [], seen = {}, i = 0;
  while ((i < hu.length || i < en.length) && out.length < max) {
    [[hu[i], 'hu'], [en[i], 'en']].forEach(function (p) {
      var q = String(p[0] || '').trim();
      if (q && !seen[q.toLowerCase()] && out.length < max) { seen[q.toLowerCase()] = true; out.push({ q: q, lang: p[1] }); }
    });
    i++;
  }
  return out;
}

/** Rövidített kifejezés: a 3 leghosszabb (legalább 4 betűs) szó, az eredeti sorrendben. */
function feedRelax_(q) {
  var words = String(q).split(/\s+/).filter(function (w) { return w.length >= 4; });
  if (words.length <= 2) return String(q).trim();
  var keep = words.map(function (w, i) { return { w: w, i: i }; }).sort(function (a, b) { return b.w.length - a.w.length || a.i - b.i; }).slice(0, 3)
    .sort(function (a, b) { return a.i - b.i; });
  return keep.map(function (x) { return x.w; }).join(' ');
}

/* ---- Google News RSS ---- */

function feedUrl_(q, lang, days, src) {
  if (src === 'bing') {
    var iv = days <= 1 ? 7 : (days <= 7 ? 8 : 9);
    return 'https://www.bing.com/news/search?q=' + encodeURIComponent(q) + '&format=rss&setmkt=' + (lang === 'hu' ? 'hu-HU' : 'en-US') + '&qft=interval%3d%22' + iv + '%22';
  }
  var loc = lang === 'hu' ? 'hl=hu&gl=HU&ceid=HU:hu' : 'hl=en-US&gl=US&ceid=US:en';
  return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:' + days + 'd') + '&' + loc;
}

function feedTag_(block, tag) {
  var m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
}
function feedDecode_(s) {
  return String(s || '').replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(Number(d)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

function feedParse_(xml) {
  var items = [], re = /<item>([\s\S]*?)<\/item>/g, m;
  while ((m = re.exec(xml))) {
    var b = m[1];
    var srcName = feedDecode_(feedTag_(b, 'source'));
    var srcUrl = (b.match(/<source[^>]*url="([^"]+)"/) || [])[1] || '';
    var title = feedDecode_(feedTag_(b, 'title'));
    if (srcName && title.slice(-(srcName.length + 3)) === ' - ' + srcName) title = title.slice(0, title.length - srcName.length - 3);
    var d = new Date(feedTag_(b, 'pubDate'));
    items.push({ src: 'google', snippet: '', title: title.trim(), source: srcName, domain: srcUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, ''), link: feedDecode_(feedTag_(b, 'link')),
      date: isNaN(d.getTime()) ? '' : Utilities.formatDate(d, 'Europe/Budapest', 'yyyy-MM-dd HH:mm') });
  }
  return items;
}

/** Bing Hírek RSS: a Bing átirányító link url= paraméteréből kiolvasható az eredeti cikk címe; az RSS rövid kivonatot is ad. */
function feedParseBing_(xml) {
  var items = [], re = /<item>([\s\S]*?)<\/item>/g, m;
  while ((m = re.exec(xml))) {
    var b = m[1], link = feedDecode_(feedTag_(b, 'link')), um = link.match(/[?&]url=([^&]+)/), orig = '';
    try { orig = um ? decodeURIComponent(um[1]) : ''; } catch (e) { orig = ''; }
    if (!/^https?:\/\//i.test(orig)) { if (/^https?:\/\/([a-z0-9-]+\.)*bing\.com/i.test(link)) continue; orig = link; }
    if (!/^https?:\/\//i.test(orig)) continue;
    var d = new Date(feedTag_(b, 'pubDate'));
    items.push({ src: 'bing', title: feedDecode_(feedTag_(b, 'title')).trim(), source: feedDecode_(feedTag_(b, 'News:Source')).trim(),
      domain: orig.replace(/^https?:\/\//i, '').replace(/[\/?#].*$/, '').replace(/^www\./, '').toLowerCase(), link: orig,
      snippet: feedDecode_(feedDecode_(feedTag_(b, 'description')).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
      date: isNaN(d.getTime()) ? '' : Utilities.formatDate(d, 'Europe/Budapest', 'yyyy-MM-dd HH:mm') });
  }
  return items;
}

/** A kérések párhuzamosan mennek (fetchAll), hiba esetén egyenként. Visszaad: [{items, code, err}]. */
function feedFetch_(jobs, days) {
  var reqs = jobs.map(function (j) { var r = { url: feedUrl_(j.q, j.lang, days, j.src), muteHttpExceptions: true }; if (j.src === 'bing') r.headers = { 'User-Agent': FEED_UA }; return r; });
  var out = [];
  for (var i = 0; i < reqs.length; i += 20) {
    var chunk = reqs.slice(i, i + 20), resps;
    try { resps = UrlFetchApp.fetchAll(chunk); }
    catch (e) {
      resps = chunk.map(function (r) { try { return UrlFetchApp.fetch(r.url, { muteHttpExceptions: true }); } catch (e2) { return { err: String(e2).slice(0, 160) }; } });
    }
    resps.forEach(function (r, ri) {
      if (r.err) { out.push({ items: [], code: 0, err: r.err }); return; }
      var code = r.getResponseCode();
      if (code !== 200) { out.push({ items: [], code: code, err: 'HTTP ' + code }); return; }
      try { out.push({ items: (jobs[i + ri].src === 'bing' ? feedParseBing_ : feedParse_)(r.getContentText()), code: code }); } catch (e3) { out.push({ items: [], code: code, err: 'Feldolgozási hiba' }); }
    });
  }
  return out;
}

/* ---- Pontozás, szűrés ---- */

function feedStems_(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9áéíóöőúüű]+/).filter(function (w) { return w.length >= 4; })
    .map(function (w) { return w.slice(0, 5); });
}

function feedNorm_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9áéíóöőúüű]+/g, ' ').trim(); }

/** Kulcsszó-pontszám: a sablon kulcsfogalmai (2 pont) és a témakör kifejezéseinek szótövei (legfeljebb 3 pont) a címben. */
function feedScore_(title, concepts, topicStems) {
  var t = String(title || '').toLowerCase();
  var hit = function (stems) { return stems.some(function (s) { return t.indexOf(s) >= 0; }); };
  var sc = 0;
  concepts.forEach(function (c) { if (c.length && hit(c)) sc += 2; });
  var tt = 0;
  topicStems.forEach(function (s) { if (t.indexOf(s) >= 0 && tt < 3) tt++; });
  return sc + tt;
}

function feedExcl_(f, topic) {
  var list = String(f.nem_erdekli || '').split(/[;,\n]/).concat(topic.kizarasok || []);
  return list.map(function (x) { return String(x).trim().toLowerCase(); }).filter(function (x) { return x.length >= 3; });
}

/* ---- A gyűjtés ---- */

/** Egy sablon gyűjtése. opts: {days, topicIds, trigger}. Nem hív AI-t. A hívó tartja a zárat, ha kell. */
function feedCollect_(ss, owner, row, opts) {
  var t0 = Date.now();
  var f = safeJson_(row.fields_json, {}), plan = safeJson_(row.plan_json, null);
  if (!plan || !plan.temakorok || !plan.temakorok.length) throw new Error('Ehhez a sablonhoz még nincs témakörterv.');
  var tplId = String(row.tpl_id), days = feedDays_(ss, opts.days), cfg = config_(ss);
  var maxQ = Math.max(1, Math.round(Number(cfg.FEED_MAX_QUERIES || 6))), maxTopic = Math.max(1, Math.round(Number(cfg.FEED_MAX_PER_TOPIC_RUN || 40)));
  var topics = plan.temakorok.filter(function (t) { return !t.ki && (!opts.topicIds || opts.topicIds.indexOf(t.id) >= 0); });
  if (!topics.length) throw new Error('Nincs bekapcsolt vagy kijelölt témakör.');
  var today = todayStr_(), earliest = shiftDate_(today, -days - 1);

  var jobs = [];
  topics.forEach(function (t) { feedQueries_(f, t, maxQ).forEach(function (x) { jobs.push({ t: t, q: x.q, lang: x.lang, src: 'bing' }); }); });
  // A Bing (közvetlen link) előbb dolgozódik fel, így az ismétlődéskor az olvasható változat marad meg.
  topics.forEach(function (t) { feedQueries_(f, t, maxQ).forEach(function (x) { jobs.push({ t: t, q: x.q, lang: x.lang, src: 'google' }); }); });
  var res = feedFetch_(jobs, days);
  // Szűk találatnál rövidített kifejezéssel második kör.
  var retry = [], retryIdx = [];
  jobs.forEach(function (j, i) {
    if (!res[i].err && res[i].items.length < FEED_SPARSE) { var r = feedRelax_(j.q); if (r && r.toLowerCase() !== j.q.toLowerCase()) { retry.push({ t: j.t, q: r, lang: j.lang, src: j.src }); retryIdx.push(i); } }
  });
  var relaxedN = 0;
  if (retry.length) {
    var res2 = feedFetch_(retry, days);
    retry.forEach(function (j, k) {
      if (!res2[k].err && res2[k].items.length > res[retryIdx[k]].items.length) { res[retryIdx[k]] = res2[k]; jobs[retryIdx[k]] = j; relaxedN++; }
    });
  }

  var existing = {};
  readTable_(ss, 'feed').forEach(function (r) {
    if (String(r.owner) === owner && String(r.tpl_id) === tplId) { existing[String(r.domain) + '|' + feedNorm_(r.title)] = true; existing[normUrl_(r.url)] = true; }
  });
  var runId = 'FR' + Date.now() + Math.floor(Math.random() * 100), foundAt = nowStr_();
  var concepts = (f.kulcsfogalmak || []).map(function (c) { return feedStems_(c); });
  var report = [], rows = [], tot = { queries: jobs.length, fetched: 0, added: 0, dup: 0, excluded: 0, errors: 0 };

  topics.forEach(function (t) {
    var rep = { topic_id: t.id, nev: t.nev, queries: 0, fetched: 0, added: 0, dup: 0, excluded: 0, outside: 0, capped: 0, errors: [] };
    var excl = feedExcl_(f, t), tstems = feedStems_([].concat(t.kereses_hu || [], t.kereses_en || []).join(' '));
    tstems = tstems.filter(function (s, i, a) { return a.indexOf(s) === i; });
    var cands = [];
    jobs.forEach(function (j, i) {
      if (j.t.id !== t.id) return;
      rep.queries++;
      var r = res[i];
      if (r.err) { rep.errors.push((j.src === 'bing' ? 'Bing: ' : 'Google: ') + j.q + ': ' + r.err); return; }
      r.items.forEach(function (it) {
        rep.fetched++;
        if (!it.title || !it.link) return;
        var low = it.title.toLowerCase(), hit = excl.filter(function (x) { return low.indexOf(x) >= 0; })[0];
        if (hit) { rep.excluded++; return; }
        if (it.date && it.date.slice(0, 10) < earliest) { rep.outside++; return; }
        var key = it.domain + '|' + feedNorm_(it.title);
        if (existing[key] || existing[normUrl_(it.link)]) { rep.dup++; return; }
        existing[key] = true; existing[normUrl_(it.link)] = true;
        cands.push({ it: it, q: j.q, lang: j.lang, score: feedScore_(it.title + ' ' + (it.snippet || ''), concepts, tstems) });
      });
    });
    cands.sort(function (a, b) { return b.score - a.score || (a.it.date < b.it.date ? 1 : (a.it.date > b.it.date ? -1 : 0)); });
    rep.capped = Math.max(0, cands.length - maxTopic);
    cands.slice(0, maxTopic).forEach(function (c, i) {
      rows.push({ feed_id: 'F' + Date.now() + Math.floor(Math.random() * 1000) + '_' + rows.length, tpl_id: tplId, owner: owner, topic_id: t.id, topic_name: t.nev,
        title: newsText_(c.it.title, 300), source_name: newsText_(c.it.source, 120), domain: c.it.domain, url: c.it.link, published: c.it.date, lang: c.lang, query: c.q,
        score: c.score, ai_rel: '', ai_reason: '', ai_why: '', ai_at: '', status: 'aktiv', run_id: runId, found_at: foundAt,
        src: c.it.src || 'google', snippet: newsText_(c.it.snippet, 400) });
      rep.added++;
    });
    tot.fetched += rep.fetched; tot.added += rep.added; tot.dup += rep.dup; tot.excluded += rep.excluded + rep.outside; tot.errors += rep.errors.length;
    report.push(rep);
  });
  appendRows_(ss, 'feed', rows);
  var note = (relaxedN ? 'rövidített kifejezéssel újrapróbálva: ' + relaxedN : '') + (tot.errors ? (relaxedN ? '; ' : '') + 'hibás lekérések: ' + tot.errors : '');
  appendRow_(ss, 'feedruns', { run_id: runId, tpl_id: tplId, owner: owner, started_at: foundAt, trigger: opts.trigger || 'kezi', days: days, topics: topics.length, queries: tot.queries,
    fetched: tot.fetched, added: tot.added, dup: tot.dup, excluded: tot.excluded, errors: tot.errors, ms: Date.now() - t0, note: note,
    detail_json: JSON.stringify(report.map(function (r) { return { id: r.topic_id, nev: r.nev, q: r.queries, f: r.fetched, a: r.added, d: r.dup, x: r.excluded + r.outside, c: r.capped, e: r.errors.slice(0, 3) }; })).slice(0, 45000) });
  return { run_id: runId, tpl_id: tplId, days: days, trigger: opts.trigger || 'kezi', totals: tot, topics: report, relaxed: relaxedN, ms: Date.now() - t0 };
}

function feedOwnActive_(ss, s, a) {
  var row = readTable_(ss, 'templates').filter(function (r) {
    return String(r.owner) === s.u && (a && a.tpl_id ? String(r.tpl_id) === String(a.tpl_id) : newsBool_(r.active));
  })[0];
  if (!row) throw new Error(a && a.tpl_id ? 'A sablon nem található.' : 'Nincs aktív sablon. Hozz létre és aktiválj egyet a Kiinduló sablon oldalon.');
  return row;
}

/** args: {tpl_id (alapból az aktív), days, topic_ids}: kézi gyűjtés. */
function feedCollectAction_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = feedOwnActive_(ss, s, a);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return feedCollect_(ss, s.u, row, { days: a.days, topicIds: Array.isArray(a.topic_ids) && a.topic_ids.length ? a.topic_ids : null, trigger: 'kezi' });
  } finally { lock.releaseLock(); }
}

/* ---- Időzítés ---- */

function feedSchedOf_(ss, owner) {
  var r = readTable_(ss, 'feedsched').filter(function (x) { return String(x.owner) === owner; })[0];
  if (!r) return { enabled: false, freq: 'naponta', weekday: 1, hour: 7, days: 2, last_run: '' };
  return { enabled: newsBool_(r.enabled), freq: String(r.freq) === 'hetente' ? 'hetente' : 'naponta', weekday: Number(r.weekday) || 1, hour: Number(r.hour), days: Number(r.days) || 2, last_run: String(r.last_run || '') };
}

/** args: {enabled, freq: naponta|hetente, weekday 1-7, hour 0-23, days 1-30}. */
function feedSchedSet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var hour = Math.round(Number(a.hour)), wd = Math.round(Number(a.weekday));
  var sc = { owner: s.u, enabled: a.enabled === true, freq: a.freq === 'hetente' ? 'hetente' : 'naponta', weekday: isFinite(wd) && wd >= 1 && wd <= 7 ? wd : 1,
    hour: isFinite(hour) && hour >= 0 && hour <= 23 ? hour : 7, days: feedDays_(ss, a.days), updated_at: nowStr_() };
  var sh = ss.getSheetByName('feedsched'), values = sh.getDataRange().getValues(), head = SCHEMA.feedsched;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === s.u) {
        sc.last_run = values[i][head.indexOf('last_run')];
        sh.getRange(i + 1, 1, 1, head.length).setValues([head.map(function (h) { return sc[h] === undefined ? '' : sc[h]; })]);
        return { sched: feedSchedOf_(ss, s.u) };
      }
    }
    sc.last_run = '';
    appendRow_(ss, 'feedsched', sc);
  } finally { lock.releaseLock(); }
  return { sched: feedSchedOf_(ss, s.u) };
}

/** Az óránkénti időzítő: az engedélyezett ütemezések szerint gyűjt. A szerkesztőből kell bekapcsolni (feedInstallTrigger). */
function feedTick_() {
  var ss = db_();
  ensureSchema_(ss);
  PropertiesService.getScriptProperties().setProperty('FEED_LAST_TICK', nowStr_());
  var now = feedNow_();
  readTable_(ss, 'feedsched').filter(function (x) { return newsBool_(x.enabled); }).forEach(function (sc) {
    var last = String(sc.last_run || '').slice(0, 10);
    var due = last !== now.date && now.hour >= Number(sc.hour) && (String(sc.freq) !== 'hetente' || now.weekday === Number(sc.weekday));
    if (!due) return;
    var owner = String(sc.owner);
    var row = readTable_(ss, 'templates').filter(function (r) { return String(r.owner) === owner && newsBool_(r.active); })[0];
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      if (row) feedCollect_(ss, owner, row, { days: sc.days, trigger: 'auto' });
    } catch (e) {
      appendRow_(ss, 'feedruns', { run_id: 'FR' + Date.now(), tpl_id: row ? String(row.tpl_id) : '', owner: owner, started_at: nowStr_(), trigger: 'auto', days: Number(sc.days) || 0,
        topics: 0, queries: 0, fetched: 0, added: 0, dup: 0, excluded: 0, errors: 1, ms: 0, note: 'Hiba: ' + String(e.message || e).slice(0, 300), detail_json: '' });
    } finally { lock.releaseLock(); }
    // Az ütemezés akkor is továbblép, ha nincs aktív sablon vagy hiba volt: másnapig nem próbálja újra.
    var sh = ss.getSheetByName('feedsched'), vals = sh.getDataRange().getValues();
    for (var i = 1; i < vals.length; i++) if (String(vals[i][0]) === owner) { sh.getRange(i + 1, SCHEMA.feedsched.indexOf('last_run') + 1).setValue(nowStr_()); break; }
  });
}

/** Egyszer futtatandó a szerkesztőből: óránkénti időzítőt hoz létre a feedTick_ függvényhez. */
function feedInstallTrigger() {
  feedRemoveTrigger();
  ScriptApp.newTrigger('feedTick_').timeBased().everyHours(1).create();
  Logger.log('A hírfolyam időzítője bekapcsolva: óránként fut.');
}

function feedRemoveTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'feedTick_') ScriptApp.deleteTrigger(t); });
}

/* ---- Felület: meta, lista, jelölés ---- */

function feedMeta_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  var out = { user: s.u, owner: o.who, readonly: o.who !== s.u, daysMax: Number(cfgVal_(ss, 'FEED_DAYS_MAX', 30)) || 30, models: MODELS,
    defaultModel: cfgVal_(ss, 'MODEL_FEED', 'claude-haiku-5-5'), defaultDeepModel: cfgVal_(ss, 'MODEL_FEED_DEEP', 'claude-sonnet-5-5'), defaultReadModel: cfgVal_(ss, 'MODEL_FEED_READ', 'claude-haiku-5-5'), sched: feedSchedOf_(ss, o.who), last_tick: PropertiesService.getScriptProperties().getProperty('FEED_LAST_TICK') || '', tpl: null };
  if (o.row) {
    var f = safeJson_(o.row.fields_json, {}), plan = safeJson_(o.row.plan_json, null);
    out.tpl = { tpl_id: String(o.row.tpl_id), name: String(o.row.name || ''), has_plan: !!(plan && plan.temakorok && plan.temakorok.length),
      topics: ((plan && plan.temakorok) || []).map(function (t) { return { id: t.id, nev: t.nev, tempo: t.tempo, ki: !!t.ki }; }) };
  }
  return out;
}

function feedOut_(r) {
  return { feed_id: String(r.feed_id), topic_id: String(r.topic_id), topic_name: String(r.topic_name || ''), title: String(r.title || ''), source_name: String(r.source_name || ''),
    domain: String(r.domain || ''), url: String(r.url || ''), published: String(r.published || ''), lang: String(r.lang || ''), score: Number(r.score) || 0,
    ai_rel: r.ai_rel === '' || r.ai_rel == null ? 0 : Number(r.ai_rel) || 0, ai_reason: String(r.ai_reason || ''), ai_why: String(r.ai_why || ''), status: String(r.status || 'aktiv'),
    found_at: String(r.found_at || ''), ai_title_hu: String(r.ai_title_hu || ''), deep_ok: String(r.deep_ok || ''), deep_url: String(r.deep_url || ''),
    deep_summary: String(r.deep_summary || ''), deep_fulltext: String(r.deep_fulltext) === 'igen',
    src: String(r.src || 'google'), snippet: String(r.snippet || ''), text_ok: String(r.text_ok || ''), text_note: String(r.text_note || '') };
}

function feedList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, tpl_id: '', items: [], runs: [], total: 0 };
  var id = String(o.row.tpl_id);
  var items = readTable_(ss, 'feed').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; }).map(feedOut_);
  items.sort(function (x, y) { return x.published < y.published ? 1 : (x.published > y.published ? -1 : 0); });
  var runs = readTable_(ss, 'feedruns').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.started_at) < String(y.started_at) ? 1 : -1; }).slice(0, 30).map(function (r) {
      return { run_id: String(r.run_id), started_at: String(r.started_at), trigger: String(r.trigger), days: Number(r.days) || 0, topics: Number(r.topics) || 0, queries: Number(r.queries) || 0,
        fetched: Number(r.fetched) || 0, added: Number(r.added) || 0, dup: Number(r.dup) || 0, excluded: Number(r.excluded) || 0, errors: Number(r.errors) || 0, ms: Number(r.ms) || 0,
        note: String(r.note || ''), detail: safeJson_(r.detail_json, []) };
    });
  return { owner: o.who, readonly: o.who !== s.u, tpl_id: id, items: items.slice(0, 1500), total: items.length, runs: runs };
}

/** args: {feed_id, status: 'aktiv'|'elvetett'} */
function feedSet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var st = a.status === 'elvetett' ? 'elvetett' : 'aktiv';
  var sh = ss.getSheetByName('feed'), values = sh.getDataRange().getValues(), head = SCHEMA.feed;
  var ci = head.indexOf('feed_id'), co = head.indexOf('owner'), cs = head.indexOf('status');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]) !== String(a.feed_id)) continue;
    if (String(values[i][co]) !== s.u) throw new Error('A találat nem található.');
    sh.getRange(i + 1, cs + 1).setValue(st);
    return { feed_id: String(a.feed_id), status: st };
  }
  throw new Error('A találat nem található.');
}

/* ---- AI-rangsorolás ---- */

function feedCandidates_(ss, owner, tplId, topicId, limit) {
  var rows = readTable_(ss, 'feed').filter(function (r) {
    return String(r.owner) === owner && String(r.tpl_id) === tplId && String(r.topic_id) === topicId && String(r.status) !== 'elvetett' && (r.ai_rel === '' || r.ai_rel == null);
  });
  rows.sort(function (x, y) { return (Number(y.score) || 0) - (Number(x.score) || 0) || (String(x.published) < String(y.published) ? 1 : -1); });
  return { all: rows.length, take: rows.slice(0, limit) };
}

function feedVars_(f, topic, cands) {
  var vars = tplPromptVars_(f);
  vars.temakor_nev = topic.nev;
  vars.temakor_leiras = topic.leiras || 'nincs megadva';
  vars.temakor_kapcsolat = topic.kapcsolat_a_temahoz || 'nincs megadva';
  vars.kizarasok_tema = (topic.kizarasok || []).join('; ') || 'nincs megadva';
  vars.darab = String(cands.length);
  vars.jeloltek = cands.map(function (r) { return String(r.feed_id) + ' | ' + String(r.title).replace(/\s+/g, ' ') + ' | ' + (String(r.source_name) || String(r.domain)) + ' | ' + String(r.published).slice(0, 10); }).join('\n');
  return vars;
}

function feedRankLimit_(v) {
  var n = Math.round(Number(v));
  return Math.max(1, Math.min(FEED_RANK_MAX, isFinite(n) && n > 0 ? n : FEED_RANK_DEFAULT));
}

/** args: {tpl_id, topic_id, limit}: kitöltött előnézet, modellhívás nélkül. */
function feedPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, a, true);
  var cd = feedCandidates_(ss, c.owner, c.tpl_id, c.topic.id, feedRankLimit_(a.limit));
  var vars = feedVars_(c.f, c.topic, cd.take);
  if (!cd.take.length) vars.jeloltek = '(jelenleg nincs értékelésre váró találat ebben a témakörben)';
  var pr = renderPrompt_(ss, 'feed_rank', vars);
  var def = PROMPTS.feed_rank, cur = getPrompt_(ss, 'feed_rank');
  var parts = def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; });
  return { key: 'feed_rank', name: def.name, version: pr.version, system: pr.system, user: pr.user, parts: parts, learned_on: cur.learned_on,
    candidates: cd.take.length, waiting: cd.all, topic: { id: c.topic.id, nev: c.topic.nev } };
}

/** args: {tpl_id, topic_id, limit, model}: a témakör még nem értékelt találatainak AI-rangsorolása (cím alapján, webkeresés nélkül). */
function feedRank_(token, args) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, args, false);
  var cd = feedCandidates_(ss, s.u, c.tpl_id, c.topic.id, feedRankLimit_(args.limit));
  if (!cd.take.length) return { topic_id: c.topic.id, ranked: 0, remaining: 0, items: [], cost_usd: 0, ms: 0 };
  var cfg = config_(ss);
  var vars = feedVars_(c.f, c.topic, cd.take);
  var pr = renderPrompt_(ss, 'feed_rank', vars);
  var model = pickModel_(args.model, cfg.MODEL_FEED || 'claude-haiku-5-5', s);
  var payload = { model: model, max_tokens: 12000, system: pr.system, messages: [{ role: 'user', content: pr.user }] };
  var res = callClaudeRaw_(ss, s.u, 'feed:' + c.topic.id, payload);
  var parsed = parseJsonLoose_(res.text);
  var list = (parsed && Array.isArray(parsed.ertekelesek)) ? parsed.ertekelesek : [];
  var byId = {};
  cd.take.forEach(function (r) { byId[String(r.feed_id)] = true; });
  var upd = {};
  list.forEach(function (e) {
    var id = String((e && e.id) || '');
    if (!byId[id] || upd[id]) return;
    upd[id] = { title: newsText_(e.cim_hu, 300), rel: Math.max(1, Math.min(5, Math.round(Number(e.relevancia) || 2))), reason: newsText_(e.indok, 300), why: newsText_(e.miert_fontos, 400) };
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss.getSheetByName('feed'), values = sh.getDataRange().getValues(), head = SCHEMA.feed;
    var ci = head.indexOf('feed_id'), cr = head.indexOf('ai_rel'), at = nowStr_(), changed = [];
    for (var i = 1; i < values.length; i++) {
      var u = upd[String(values[i][ci])];
      if (!u) continue;
      sh.getRange(i + 1, cr + 1, 1, 4).setValues([[u.rel, u.reason, u.why, at]]);
      sh.getRange(i + 1, head.indexOf('ai_title_hu') + 1).setValue(u.title);
      var o = feedOut_(readRowObj_(head, values[i]));
      o.ai_rel = u.rel; o.ai_reason = u.reason; o.ai_why = u.why; o.ai_title_hu = u.title;
      changed.push(o);
    }
  } finally { lock.releaseLock(); }
  return { topic_id: c.topic.id, topic_name: c.topic.nev, ranked: changed.length, requested: cd.take.length, remaining: cd.all - changed.length, items: changed,
    comment: parsed ? newsText_(parsed.megjegyzes, 300) : '', cost_usd: res.cost, ms: res.ms, model: model, prompt_ver: pr.version, raw: parsed ? '' : String(res.text || '').slice(0, 1200) };
}

function readRowObj_(head, row) {
  var o = {};
  head.forEach(function (h, i) { o[h] = row[i]; });
  return o;
}

/* =========================================================================
 * Cikk beolvasása (AI nélkül) és elolvasás (a beolvasott szöveg összefoglalása)
 * ========================================================================= */

/** Egyszerű szövegkinyerés: <article> vagy a bekezdések, a menü, script, stílus és lábrész nélkül. */
function feedExtract_(html) {
  var h = String(html || '').replace(/<(script|style|noscript|nav|header|footer|aside|form|svg|iframe)[\s\S]*?<\/\1>/gi, ' ');
  var art = h.match(/<article[\s\S]*?<\/article>/i);
  var scope = art ? art[0] : h;
  var paras = [], re = /<(p|h1|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi, m;
  while ((m = re.exec(scope))) {
    var t = feedDecode_(m[2].replace(/<[^>]+>/g, ' ')).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length >= 40) paras.push(t);
  }
  return paras.join('\n');
}

/** args: {feed_ids: [legfeljebb 8], force}: a Bing-eredetű (közvetlen linkű) találatok cikkszövegének letöltése. Nem hív AI-t, nem kell hozzá kulcs. */
function feedRead_(token, args) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ids = (Array.isArray(args.feed_ids) ? args.feed_ids : [args.feed_id]).filter(Boolean).slice(0, 8).map(String);
  if (!ids.length) throw new Error('Nincs kijelölt találat.');
  var sh = ss.getSheetByName('feed'), values = sh.getDataRange().getValues(), head = SCHEMA.feed;
  var col = function (n) { return head.indexOf(n); };
  var targets = [], results = [];
  for (var i = 1; i < values.length; i++) {
    var id = String(values[i][col('feed_id')]);
    if (ids.indexOf(id) < 0) continue;
    if (String(values[i][col('owner')]) !== s.u) continue;
    var url = String(values[i][col('url')]);
    if (/^https?:\/\/news\.google\.com\//i.test(url)) { results.push({ feed_id: id, ok: false, why: 'Google Hírek átirányító link: a cikk nem olvasható be közvetlenül', row: i, skip: true }); continue; }
    if (String(values[i][col('text_ok')]) === 'igen' && !args.force) { results.push({ feed_id: id, ok: true, why: '', row: i, skip: true }); continue; }
    targets.push({ id: id, row: i, url: url });
  }
  var max = Math.max(1000, Number(cfgVal_(ss, 'FEED_TEXT_MAX', 6000)) || 6000);
  var reqs = targets.map(function (t) { return { url: t.url, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': FEED_UA, 'Accept-Language': 'hu,en;q=0.8', 'Accept': 'text/html,application/xhtml+xml' } }; });
  var resps;
  try { resps = reqs.length ? UrlFetchApp.fetchAll(reqs) : []; }
  catch (e) { resps = reqs.map(function (r) { try { return UrlFetchApp.fetch(r.url, r); } catch (e2) { return { err: String(e2).slice(0, 120) }; } }); }
  var at = nowStr_(), lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    targets.forEach(function (t, k) {
      var r = resps[k], ok = false, text = '', note = '';
      if (r.err) note = 'a letöltés nem sikerült';
      else {
        var code = r.getResponseCode(), ct = String((r.getHeaders() || {})['Content-Type'] || '');
        if (code !== 200) note = 'HTTP ' + code;
        else if (ct && ct.toLowerCase().indexOf('html') < 0) note = 'nem HTML oldal';
        else { text = feedExtract_(r.getContentText()); if (text.length < 400) { note = 'túl rövid szöveg (fizetőfal, tiltás vagy dinamikus oldal)'; text = ''; } else { ok = true; text = text.slice(0, max); } }
      }
      sh.getRange(t.row + 1, col('text_ok') + 1, 1, 4).setValues([[ok ? 'igen' : 'nem', text, at, note]]);
      results.push({ feed_id: t.id, ok: ok, why: note, chars: text.length, row: t.row });
    });
  } finally { lock.releaseLock(); }
  var fresh = ss.getSheetByName('feed').getDataRange().getValues();
  var items = results.map(function (x) { return feedOut_(readRowObj_(head, fresh[x.row])); });
  return { results: results.map(function (x) { return { feed_id: x.feed_id, ok: x.ok, why: x.why, chars: x.chars || 0 }; }), items: items };
}

PROMPTS.feed_read = {
  name: 'Hírfolyam: elolvasás (beolvasott cikkszövegből)',
  where: 'Hírek oldal, Napi hírfolyam: a rendszer letölti a cikk szövegét (AI nélkül), és ez a prompt a szöveg alapján magyar fordítást, összefoglalót és pontosabb relevanciát ad. Nem használ webeszközt, ezért olcsó.',
  vars: tplVars_({
    temakor_nev: 'a témakör neve', temakor_leiras: 'a témakör körülírása', temakor_kapcsolat: 'a témakör kapcsolata a doktori témához', kizarasok_tema: 'a témakör saját kizárásai',
    cim: 'a találat eredeti címe', kiado: 'a kiadó', datum: 'a megjelenés napja', nyelv: 'a cím nyelve', kivonat: 'a hírgyűjtő rövid kivonata', szoveg: 'a cikkből automatikusan kinyert szöveg'
  }),
  sample: tplSample_({
    temakor_nev: 'Keresletervezési szoftverpiac és szolgáltatói lépések', temakor_leiras: 'Szolgáltatói bejelentések, felvásárlások.', temakor_kapcsolat: 'A piaci szereplők lépései a bevezetési döntéseket befolyásolják.',
    kizarasok_tema: 'értékesítési előrejelzés (CRM)', cim: 'Eagle Foods pilots AI model for demand forecasting', kiado: 'LetsDataScience', datum: '2026-12-08', nyelv: 'en',
    kivonat: 'Eagle Foods pilots an Infor-built AI model...', szoveg: 'Eagle Foods, the maker of Helper, is piloting an AI demand forecasting model...'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási hírszerkesztő vagy. Egy gyakorló vezető doktori kutatásához olvasol el egy hírcikket, és magyarul összefoglalod. Kizárólag a megadott cikkszövegből dolgozol, nem keresel a weben, és nem találsz ki a szövegben nem szereplő tényeket.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat és a cikk', role: 'user',
      req: ['cim', 'szoveg'],
      help: 'A cikk adatai és a letöltött szöveg (az első néhány ezer karakter). A szöveget a rendszer automatikusan nyerte ki az oldalból, ezért lehet benne zaj.',
      text: [
        'Feladat: értékeld az alábbi cikket a(z) {{temakor_nev}} témakör szempontjából.',
        'Témakör körülírása: {{temakor_leiras}}',
        'Miért fontos a hallgatónak: {{temakor_kapcsolat}}',
        '',
        'Cím: {{cim}}',
        'Kiadó: {{kiado}}',
        'Megjelenés: {{datum}}',
        'A cím nyelve: {{nyelv}}',
        'A hírgyűjtő kivonata: {{kivonat}}',
        '',
        'A cikk szövege (automatikusan kinyerve, rövidítve):',
        '{{szoveg}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'A szöveg automatikusan készült, ezért lehet benne menü, ajánló, megjegyzés vagy más zaj. Csak a cikk lényegét használd. Ha a szöveg nem a megadott cikkről szól, vagy olvashatatlan, a "megtalalt" legyen false, és ne írj összefoglalót.',
        'Az összefoglaló magyarul, 3-4 mondat, csak a szövegben szereplő tényekről. Számot, nevet, dátumot csak akkor írj, ha a szövegben szerepel. Ha a szöveg csak a cikk elejét tartalmazza, jelezd a megjegyzésben.',
        'Relevancia: 5 = közvetlenül a doktori témához és a témakörhöz szól, és új tudást ad; 3 = kapcsolódik, de általánosabb; 1 = nem ehhez a témához tartozik. Az indok 1 mondat, a "miért fontos" 1-2 mondat a hallgató szerepe szempontjából.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Az ilyen cikket 1-es relevanciával értékeld.',
        'A témakör saját kizárásai: {{kizarasok_tema}}.'
      ].join('\n') },
    { id: 'kimenet', label: '6. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"megtalalt":true|false,"cim_hu":string (magyar fordítás, magyar címnél üres),"osszefoglalo":string (magyar, 3-4 mondat),"miert_fontos":string,"relevancia":1|2|3|4|5,"relevancia_indok":string (1 mondat),"datum":string (YYYY-MM-DD vagy üres),"megjegyzes":string (elhagyható)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('feed_read');

/* =========================================================================
 * Mélyolvasás webkereséssel (drágább, tartalék a Google-eredetű találatokhoz)
 * ========================================================================= */

PROMPTS.feed_deep = {
  name: 'Hírfolyam: mélyolvasás webkereséssel (drágább)',
  where: 'Hírek oldal, Napi hírfolyam: olyan találatnál, amelynek nincs közvetlen linkje (Google Hírek), a modell webkereséssel és oldalletöltéssel keresi meg és olvassa el az eredeti cikket. Drágább, ezért csak kérésre fut.',
  vars: tplVars_({
    temakor_nev: 'a témakör neve', temakor_leiras: 'a témakör körülírása', temakor_kapcsolat: 'a témakör kapcsolata a doktori témához', kizarasok_tema: 'a témakör saját kizárásai',
    cim: 'a találat eredeti címe', kiado: 'a kiadó', datum: 'a megjelenés napja', nyelv: 'a cím nyelve', kivonat: 'a hírgyűjtő rövid kivonata', szoveg: 'a cikkből kinyert szöveg (itt nem használt)'
  }),
  sample: tplSample_({
    temakor_nev: 'Keresletervezési szoftverpiac és szolgáltatói lépések', temakor_leiras: 'Szolgáltatói bejelentések, felvásárlások.', temakor_kapcsolat: 'A piaci szereplők lépései a bevezetési döntéseket befolyásolják.',
    kizarasok_tema: 'értékesítési előrejelzés (CRM)', cim: 'UNFI expands AI to supplier network', kiado: 'Distribution Strategy', datum: '2026-12-08', nyelv: 'en', kivonat: 'nincs', szoveg: 'nincs'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási hírszerkesztő vagy. Egy gyakorló vezető doktori kutatásához olvasol el egy konkrét hírcikket, és magyarul összefoglalod. Csak azt írod le, ami az elolvasott oldalon valóban szerepel.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'user',
      req: ['cim', 'kiado'],
      help: 'A találat adatai a hírfolyamból. A modell ezek alapján keresi meg az eredeti cikket.',
      text: [
        'Feladat: keresd meg és olvasd el az alábbi cikket, majd értékeld a(z) {{temakor_nev}} témakör szempontjából.',
        'Témakör körülírása: {{temakor_leiras}}',
        'Miért fontos a hallgatónak: {{temakor_kapcsolat}}',
        '',
        'A cikk adatai:',
        'Cím: {{cim}}',
        'Kiadó: {{kiado}}',
        'Megjelenés: {{datum}}',
        'A cím nyelve: {{nyelv}}',
        '',
        'Lépések: 1. keresd meg az eredeti cikket a címmel és a kiadóval (a hírgyűjtő átirányító linkje nem használható); 2. nyisd meg és olvasd el; 3. készíts magyar összefoglalót és értékeld.'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Csak olyan oldalt fogadj el, amelynek címe lényegében egyezik a megadottal, és amelyet a megadott kiadó közölt. Ha nem találod meg, vagy az oldal nem olvasható, a "megtalalt" legyen false, és ne írj összefoglalót.',
        'Az összefoglaló magyarul, 3-4 mondat, csak az elolvasott oldal tényeiről. Számot, nevet, dátumot csak akkor írj, ha az az oldalon szerepel. Ha csak a cikk eleje volt olvasható (fizetőfal), jelezd a megjegyzésben.',
        'Relevancia: 5 = közvetlenül a doktori témához és a témakörhöz szól, és új tudást ad; 3 = kapcsolódik, de általánosabb; 1 = nem ehhez a témához tartozik. Az indok 1 mondat, a "miért fontos" 1-2 mondat a hallgató szerepe szempontjából.',
        'Az "url" a megnyitott eredeti oldal valódi címe legyen, ahogy a keresési vagy letöltési eredményben szerepelt.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Az ilyen cikket 1-es relevanciával értékeld.',
        'A témakör saját kizárásai: {{kizarasok_tema}}.'
      ].join('\n') },
    { id: 'kimenet', label: '6. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"megtalalt":true|false,"url":string,"cim_hu":string (magyar fordítás, magyar címnél üres),"osszefoglalo":string (magyar, 3-4 mondat),"miert_fontos":string,"relevancia":1|2|3|4|5,"relevancia_indok":string (1 mondat),"datum":string (YYYY-MM-DD vagy üres),"megjegyzes":string (elhagyható)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('feed_deep');

function feedDeepRow_(ss, s, a, forPreview) {
  var r = readTable_(ss, 'feed').filter(function (x) { return String(x.feed_id) === String(a.feed_id); })[0];
  if (!r || (String(r.owner) !== s.u && !(forPreview && s.r === 'admin'))) throw new Error('A találat nem található.');
  var trow = readTable_(ss, 'templates').filter(function (t) { return String(t.tpl_id) === String(r.tpl_id); })[0];
  if (!trow) throw new Error('A találat sablonja nem található.');
  var f = safeJson_(trow.fields_json, {}), plan = safeJson_(trow.plan_json, null);
  var topic = ((plan && plan.temakorok) || []).filter(function (t) { return t.id === String(r.topic_id); })[0] || { nev: String(r.topic_name || '') };
  return { r: r, f: f, topic: topic };
}

function feedDeepVars_(f, topic, r) {
  var vars = tplPromptVars_(f);
  vars.temakor_nev = topic.nev;
  vars.temakor_leiras = topic.leiras || 'nincs megadva';
  vars.temakor_kapcsolat = topic.kapcsolat_a_temahoz || 'nincs megadva';
  vars.kizarasok_tema = (topic.kizarasok || []).join('; ') || 'nincs megadva';
  vars.cim = String(r.title);
  vars.kiado = String(r.source_name || r.domain || 'ismeretlen');
  vars.datum = String(r.published || '').slice(0, 10) || 'ismeretlen';
  vars.nyelv = String(r.lang || 'ismeretlen');
  vars.kivonat = String(r.snippet || '') || 'nincs';
  vars.szoveg = String(r.text_ok) === 'igen' ? String(r.text) : '(a cikk szövege még nincs beolvasva; az Elolvasás gombra a rendszer letölti, és az első néhány ezer karaktere ide kerül)';
  return vars;
}

/** args: {feed_id, mode: 'web'|alapból szöveges}: a kitöltött előnézet, modellhívás nélkül. */
function feedDeepPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var d = feedDeepRow_(ss, s, a, true), key = a.mode === 'web' ? 'feed_deep' : 'feed_read';
  var pr = renderPrompt_(ss, key, feedDeepVars_(d.f, d.topic, d.r));
  var def = PROMPTS[key], cur = getPrompt_(ss, key);
  return { key: key, mode: key === 'feed_deep' ? 'web' : 'text', name: def.name, version: pr.version, system: pr.system, user: pr.user, learned_on: cur.learned_on,
    parts: def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; }), title: String(d.r.title), text_ready: String(d.r.text_ok) === 'igen' };
}

/** args: {feed_id, model, mode: 'web'}: alapból a beolvasott szövegből dolgozik (webeszköz nélkül, olcsó); a 'web' mód webkeresést és oldalletöltést használ. */
function feedDeep_(token, args) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var d = feedDeepRow_(ss, s, args, false), r = d.r, cfg = config_(ss), web = args.mode === 'web';
  if (!web && String(r.text_ok) !== 'igen') throw new Error('A cikk szövege még nincs beolvasva. Előbb használd az Elolvasás gombot.');
  var pr = renderPrompt_(ss, web ? 'feed_deep' : 'feed_read', feedDeepVars_(d.f, d.topic, r));
  var payload, model;
  if (web) {
    model = pickModel_(args.model, cfg.MODEL_FEED_DEEP || 'claude-sonnet-5-5', s);
    payload = { model: model, max_tokens: 4000, system: pr.system, messages: [{ role: 'user', content: pr.user }],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }, { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 2, max_content_tokens: 6000 }] };
  } else {
    model = pickModel_(args.model, cfg.MODEL_FEED_READ || 'claude-haiku-5-5', s);
    payload = { model: model, max_tokens: 1800, system: pr.system, messages: [{ role: 'user', content: pr.user }] };
  }
  var res = callClaudeRaw_(ss, s.u, (web ? 'feeddeep:' : 'feedread:') + r.topic_id, payload);
  var seen = {}, fetched = {};
  (res.body.content || []).forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach(function (x) { if (x && x.url) seen[normUrl_(x.url)] = true; });
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url) { fetched[normUrl_(b.content.url)] = true; seen[normUrl_(b.content.url)] = true; }
  });
  var parsed = parseJsonLoose_(res.text), p = parsed || {};
  var url = web ? String(p.url || '').trim() : String(r.url);
  var found = p.megtalalt === true && String(p.osszefoglalo || '').trim().length > 0 && (!web || (/^https?:\/\//i.test(url) && !!seen[normUrl_(url)]));
  var why = '';
  if (!found) why = !parsed ? 'feldolgozhatatlan válasz' : (web && p.megtalalt === true && String(p.osszefoglalo || '').trim() ? 'a megadott oldal nem szerepelt a keresési eredményekben' :
    (web ? 'az eredeti cikket nem sikerült megtalálni vagy elolvasni' : 'a modell szerint a letöltött szöveg nem a cikkről szól vagy olvashatatlan'));
  var fulltext = web ? !!fetched[normUrl_(url)] : true;

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var out = null;
  try {
    var sh = ss.getSheetByName('feed'), values = sh.getDataRange().getValues(), head = SCHEMA.feed, ci = head.indexOf('feed_id'), at = nowStr_();
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][ci]) !== String(r.feed_id)) continue;
      var row = readRowObj_(head, values[i]);
      var titleHu = found && newsText_(p.cim_hu, 300) ? newsText_(p.cim_hu, 300) : String(row.ai_title_hu || '');
      sh.getRange(i + 1, head.indexOf('ai_title_hu') + 1, 1, 6).setValues([[titleHu, found ? 'igen' : 'nem', found ? url : '', found ? newsText_(p.osszefoglalo, 1200) : '', at, found && fulltext ? 'igen' : 'nem']]);
      if (found) {
        var rel = Math.max(1, Math.min(5, Math.round(Number(p.relevancia) || 2)));
        sh.getRange(i + 1, head.indexOf('ai_rel') + 1, 1, 4).setValues([[rel, newsText_(p.relevancia_indok, 300), newsText_(p.miert_fontos, 400), at]]);
        var dd = String(p.datum || '').trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dd) && !String(row.published)) sh.getRange(i + 1, head.indexOf('published') + 1).setValue(dd);
        row.ai_rel = rel; row.ai_reason = newsText_(p.relevancia_indok, 300); row.ai_why = newsText_(p.miert_fontos, 400);
      }
      row.ai_title_hu = titleHu; row.deep_ok = found ? 'igen' : 'nem'; row.deep_url = found ? url : ''; row.deep_summary = found ? newsText_(p.osszefoglalo, 1200) : '';
      row.deep_fulltext = found && fulltext ? 'igen' : 'nem';
      out = feedOut_(row);
      break;
    }
  } finally { lock.releaseLock(); }
  if (!out) throw new Error('A találat nem található.');
  return { item: out, found: found, why: why, note: newsText_(p.megjegyzes, 300), cost_usd: res.cost, ms: res.ms, model: model, mode: web ? 'web' : 'text', prompt_ver: pr.version,
    raw: parsed ? '' : String(res.text || '').slice(0, 1000) };
}
