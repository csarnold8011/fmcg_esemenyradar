/**
 * Eseményradar 2.0: Hírek és szakmai források (külön fájl: Hirek.gs, a Sablon.gs UTÁN)
 *
 * Az aktív sablon témakörterve irányítja a gyűjtést: témakörönként egy (vagy 10 forrás felett két) modellhívás
 * webkereséssel, a találatok ellenőrzése (a forrásnak szerepelnie kellett a keresési eredményekben), időablak,
 * ismétlés- és kizárás-szűrés. Az eredmény a `news` lapra kerül, a futások jelentése a `newsruns` lapra.
 *
 * Döntések (2026-12-09):
 *  - megjelenési dátum nélküli találat bekerülhet, "dátum bizonytalan" jelöléssel, külön kezelve;
 *  - az 1-es relevanciájú találat tárolódik, de alapból rejtett (a felületen megmutatható);
 *  - a földrajz és a nyelv kizárólag a sablonból jön;
 *  - a keresőkifejezésekben nincs évszám vagy időre utaló szó (kivéve, ha a hallgató kéri).
 *
 * A modellhívás a közös callClaudeRaw_ függvényen megy, így az 1.5 saját kulcsos módjában is működik. A művelet a
 * külső hívás előtt nem ír az adatbázisba (az újrafuttatás biztonságos).
 */

if (typeof TPL_VARS === 'undefined') throw new Error('A Hirek fájlnak a Sablon fájl után kell következnie (a szerkesztőben húzd lejjebb).');

// Verziószám-emelés: ettől futnak le újra a sémaellenőrzés (új lapok: news, newsruns) és az új config-kulcsok felvétele.
APP_VERSION = '2.0-dev-2';

SCHEMA.news = ['news_id', 'tpl_id', 'owner', 'topic_id', 'topic_name', 'url', 'source_name', 'source_type', 'lang', 'published', 'date_uncertain',
  'title', 'summary', 'why', 'relevance', 'relevance_reason', 'extra_sources_json', 'fulltext_ok', 'status', 'run_id', 'collected_at'];
SCHEMA.newsruns = ['run_id', 'tpl_id', 'owner', 'topic_id', 'topic_name', 'started_at', 'days', 'part', 'target', 'candidates', 'added', 'hidden',
  'dropped_n', 'dropped_json', 'cost_usd', 'ms', 'model', 'prompt_ver', 'note'];

CONFIG_V13.push(
  { key: 'MODEL_NEWS', value: 'claude-sonnet-5-5', note: 'Hírek: a gyűjtés alapértelmezett modellje' },
  { key: 'NEWS_MAX_SEARCH', value: 10, note: 'Hírek: webkeresések felső korlátja hívásonként' },
  { key: 'NEWS_MAX_FETCH', value: 5, note: 'Hírek: teljes szöveges lekérések felső korlátja hívásonként' },
  { key: 'NEWS_DAYS_MAX', value: 90, note: 'Hírek: a legnagyobb időablak napokban' }
);

var NEWS_DAYS_DEFAULT = 14;
var NEWS_CALL_SPLIT = 10;   // ennél több forrásnál a témakör gyűjtése két hívásra bomlik

/* =========================================================================
 * Prompt (a Sablon.gs hétrészes vázával)
 * ========================================================================= */

var NEWS_ITEM_SCHEMA = '{"cim":string (a forrás címe magyarul; idegen nyelvű forrásnál magyar fordítás),"url":string (a megnyitható oldal pontos címe),' +
  '"forras_nev":string (a kiadó vagy intézmény neve),"datum":string ("YYYY-MM-DD" a megjelenés napja; ha nem derül ki a forrásból, üres szöveg),' +
  '"tipus":"hirek"|"szakmai"|"hatosagi"|"statisztika"|"ceges"|"kutatasi","nyelv":string (a forrás nyelve, például hu, en, de),' +
  '"osszefoglalo":string (2-3 mondat, saját szavakkal),"miert_fontos":string (1-2 mondat: mit jelent a hallgató szerepe és doktori témája szempontjából),' +
  '"relevancia":1|2|3|4|5,"relevancia_indok":string (1 mondat),"tovabbi_forrasok":[{"forras_nev":string,"url":string}] (0-3 másik forrás ugyanerről)}';

PROMPTS.news_gather = {
  name: 'Hírek: forrásgyűjtés témakörönként',
  where: 'Hírek és szakmai források oldal, egy témakör gyűjtése: az aktív sablon témakörére webkeresést futtat, és relevancia szerint rendezett forráslistát ad. A Kutatói kontextus a sablon mezőiből, a Feladat a témakör adataiból töltődik.',
  vars: tplVars_({
    temakor_nev: 'a témakör neve', temakor_leiras: 'a témakör körülírása', temakor_kapcsolat: 'a témakör kapcsolata a doktori témához',
    kereses: 'ennek a hívásnak a kiinduló keresőkifejezései', kizarasok_tema: 'a témakör saját kizárásai',
    legkorabbi: 'az időablak első napja', mai_datum: 'az időablak utolsó napja', napok: 'az időablak hossza napokban',
    darab: 'legfeljebb ennyi találatot kér a modelltől', cel: 'a hívás célja (használható források száma)', ismert: 'a témakör már ismert találatainak címe'
  }),
  sample: tplSample_({
    temakor_nev: 'Árszabályozás és árrésstop', temakor_leiras: 'Hatósági árak, árrésstop és hatásuk a kiskereskedelemre.',
    temakor_kapcsolat: 'A saját márkás árazás mozgásterét közvetlenül befolyásolja.', kereses: 'árrésstop kiskereskedelem; margin cap retail Hungary',
    kizarasok_tema: 'üzemanyagárak', legkorabbi: '2026-11-25', mai_datum: '2026-12-09', napok: '14', darab: '13', cel: '10',
    ismert: 'Meghosszabbították az árrésstopot'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási forráskereső és hírszerkesztő vagy. Webkereséssel és a találatok megnyitásával friss híreket, szakmai elemzéseket, hatósági és statisztikai közléseket gyűjtesz egy gyakorló vezető doktori kutatásához és szakmai munkájához. Magyarul írsz. Csak olyan forrást adsz meg, amelyet a keresés vagy a lekérés során ténylegesen megtaláltál.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'user',
      req: ['temakor_nev', 'legkorabbi', 'mai_datum', 'darab'],
      help: 'A témakör adatai a témakörtervből, az időablak a felületen megadott napokból számolódik.',
      text: [
        'Feladat: gyűjts forrásokat erre a témakörre: {{temakor_nev}}',
        'Körülírás: {{temakor_leiras}}',
        'Miért fontos a hallgatónak: {{temakor_kapcsolat}}',
        'Kiinduló keresőkifejezések (szabadon alakíthatod és bővítheted őket): {{kereses}}',
        'Időablak: csak a {{legkorabbi}} és {{mai_datum}} között megjelent anyagok érdekesek ({{napok}} nap).',
        'Legfeljebb {{darab}} találatot adj, relevancia szerint csökkenő sorrendben. A cél {{cel}} használható forrás, a többi tartalék.'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Egy találat egy konkrét, megnyitható oldal (cikk, elemzés, közlemény, adatsor), ne főoldal, kereső- vagy kategóriaoldal.',
        'A megjelenési dátumot a forrásból olvasd ki. Ha nem derül ki, hagyd üresen, soha ne találj ki dátumot.',
        'Az elsődleges forrást (hatóság, vállalat, statisztikai hivatal, kutatóintézet) részesítsd előnyben a róla szóló másodlagos híradással szemben; ha mindkettőt megtaláltad, az elsődleges legyen a főforrás, a másik a további forrás.',
        'A találatok típusa a hallgató által választott forrástípusokból kerüljön ki: {{forrastipusok}}. Ha nincs megadva, bármely típus jó.',
        'A források nyelve: {{nyelvek}}. Ha a német is szerepel, a kifejezések német megfelelőivel is keress.',
        'A földrajzi kör: {{foldrajz}}. Ezen kívüli forrást csak akkor adj, ha közvetlenül ehhez a körhöz kapcsolódik.',
        'Relevancia: 5 = közvetlenül a doktori témához és a témakörhöz szól, és új tudást ad; 3 = kapcsolódik, de általánosabb; 1 = csak távolról érinti. A relevancia indokát egy mondatban írd le.',
        'Ne adj két találatot ugyanarról az eseményről, hacsak nem különböző típusú forrásról van szó. Az összefoglaló saját megfogalmazású legyen, szó szerinti idézet nélkül.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Ilyen témájú találatot ne adj.',
        'A témakör saját kizárásai: {{kizarasok_tema}}.',
        'A keresőkifejezésekben ne szerepeljen évszám, konkrét dátum vagy időre utaló szó (például 2025, idei, legújabb); az időablakot a megjelenési dátum ellenőrzésével tartsd be. Kivétel, ha a hallgató a sablonban kifejezetten kéri.',
        'Ne adj hirdetést, szponzorált tartalmat, állásajánlatot, fórumbejegyzést vagy ismeretlen eredetű blogot, ha van jobb forrás.'
      ].join('\n') },
    { id: 'ismert', label: '6. Már ismert találatok', role: 'user', cond: 'ismert',
      help: 'Csak akkor kerül a promptba, ha ehhez a témakörhöz már van gyűjtött találat.',
      text: 'Ezekről a találatokról már tudunk, ne ismételd őket: {{ismert}}' },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, a gyűjtés eredménye elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"talalatok":[' + NEWS_ITEM_SCHEMA + '],"megjegyzes":string (1-2 mondat: mit találtál, és hol volt kevés vagy gyenge forrás)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('news_gather');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.newsMeta = function (t, a) { return newsMeta_(t, a); };
ACTIONS.newsList = function (t, a) { return newsList_(t, a); };
ACTIONS.newsSet = function (t, a) { return newsSet_(t, a); };
ACTIONS.newsPreview = function (t, a) { return newsPreview_(t, a); };
ACTIONS.newsGather = function (t, a) { return newsGather_(t, a); };

function newsBool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

function newsDays_(ss, v) {
  var max = Math.max(1, Number(cfgVal_(ss, 'NEWS_DAYS_MAX', 90)) || 90);
  var n = Math.round(Number(v));
  return Math.max(1, Math.min(max, isFinite(n) && n > 0 ? n : NEWS_DAYS_DEFAULT));
}

/** A hívás terve egy témakörre: hány forrás, hány hívás, hány keresés. */
function newsPlan_(ss, f, topic) {
  var n = Math.round(Number(topic.forrasszam));
  if (!isFinite(n) || n < 1) n = Math.round(Number(f.forrasszam));
  if (!isFinite(n) || n < 1) n = TPL_SRC_DEFAULT;
  n = Math.min(TPL_SRC_MAX, n);
  var calls = n > NEWS_CALL_SPLIT ? 2 : 1;
  var per = Math.ceil(n / calls);
  var cfg = config_(ss);
  return {
    sources: n, calls: calls, per_call: per,
    candidates: Math.ceil(per * 1.3),
    searches: Math.min(Number(cfg.NEWS_MAX_SEARCH || 10), 3 + Math.ceil(per * 0.6)),
    fetches: Math.min(Number(cfg.NEWS_MAX_FETCH || 5), 2 + Math.ceil(per / 4))
  };
}

/** A hívás keresőkifejezései: a sablon nyelvei szerint, két hívásnál felváltva elosztva. */
function newsTerms_(f, topic, part, calls) {
  var langs = f.nyelvek || [];
  var list = [];
  if (langs.indexOf('hu') >= 0) list = list.concat(topic.kereses_hu || []);
  if (langs.indexOf('en') >= 0 || langs.indexOf('de') >= 0 || !list.length) list = list.concat(topic.kereses_en || []);
  if (!list.length) list = (topic.kereses_hu || []).concat(topic.kereses_en || []);
  list = list.filter(function (x, i, all) { return x && all.indexOf(x) === i; });
  if (calls > 1) {
    var sub = list.filter(function (x, i) { return i % calls === part - 1; });
    if (sub.length) list = sub;
  }
  return list;
}

function newsTplOf_(ss, s, a) {
  var who = tplWho_(s, a);
  var rows = tplRows_(ss, who);
  var r = a && a.tpl_id ? rows.filter(function (x) { return String(x.tpl_id) === String(a.tpl_id); })[0]
                        : rows.filter(function (x) { return tplBool_(x.active); })[0];
  return { who: who, row: r || null };
}

function newsTopicOut_(ss, f, t) {
  var p = newsPlan_(ss, f, t);
  return { id: t.id, nev: t.nev, tempo: t.tempo, ki: !!t.ki, forrasszam: p.sources, hivasok: p.calls };
}

function newsMeta_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  var out = { user: s.u, owner: o.who, readonly: o.who !== s.u, daysDefault: NEWS_DAYS_DEFAULT, daysMax: Number(cfgVal_(ss, 'NEWS_DAYS_MAX', 90)) || 90,
              models: MODELS, defaultModel: cfgVal_(ss, 'MODEL_NEWS', 'claude-sonnet-5-5'), sourceTypes: TPL_SOURCE_TYPES, tpl: null };
  if (o.row) {
    var f = safeJson_(o.row.fields_json, {});
    var plan = safeJson_(o.row.plan_json, null);
    out.tpl = { tpl_id: String(o.row.tpl_id), name: String(o.row.name || ''), active: tplBool_(o.row.active), has_plan: !!(plan && plan.temakorok && plan.temakorok.length),
                topics: ((plan && plan.temakorok) || []).map(function (t) { return newsTopicOut_(ss, f, t); }) };
  }
  return out;
}

function newsOut_(r) {
  return { news_id: String(r.news_id), tpl_id: String(r.tpl_id), topic_id: String(r.topic_id), topic_name: String(r.topic_name || ''),
    url: String(r.url || ''), source_name: String(r.source_name || ''), source_type: String(r.source_type || ''), lang: String(r.lang || ''),
    published: String(r.published || ''), date_uncertain: newsBool_(r.date_uncertain), title: String(r.title || ''), summary: String(r.summary || ''),
    why: String(r.why || ''), relevance: Number(r.relevance) || 1, relevance_reason: String(r.relevance_reason || ''),
    extra_sources: safeJson_(r.extra_sources_json, []), fulltext_ok: newsBool_(r.fulltext_ok), status: String(r.status || 'aktiv'),
    run_id: String(r.run_id || ''), collected_at: String(r.collected_at || '') };
}

/** args: {tpl_id (alapból az aktív), view (admin: u:<név>)}. Visszaadja a találatokat és az utolsó futások jelentését. */
function newsList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, tpl_id: '', items: [], runs: [] };
  var id = String(o.row.tpl_id);
  var items = readTable_(ss, 'news').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .map(newsOut_);
  items.sort(function (x, y) { return x.collected_at < y.collected_at ? 1 : -1; });
  var runs = readTable_(ss, 'newsruns').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.started_at) < String(y.started_at) ? 1 : -1; }).slice(0, 60)
    .map(function (r) {
      return { run_id: String(r.run_id), topic_id: String(r.topic_id), topic_name: String(r.topic_name || ''), started_at: String(r.started_at),
        days: Number(r.days) || 0, part: Number(r.part) || 1, target: Number(r.target) || 0, candidates: Number(r.candidates) || 0, added: Number(r.added) || 0,
        hidden: Number(r.hidden) || 0, dropped_n: Number(r.dropped_n) || 0, dropped: safeJson_(r.dropped_json, []), cost_usd: Number(r.cost_usd) || 0,
        ms: Number(r.ms) || 0, model: String(r.model || ''), note: String(r.note || '') };
    });
  return { owner: o.who, readonly: o.who !== s.u, tpl_id: id, items: items.slice(0, 600), runs: runs };
}

/** args: {news_id, status: 'aktiv'|'elvetett'}: a találat elvetése vagy visszavétele (csak a sajátját). */
function newsSet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var st = a.status === 'elvetett' ? 'elvetett' : 'aktiv';
  var sh = ss.getSheetByName('news');
  var values = sh.getDataRange().getValues(), head = SCHEMA.news;
  var ci = head.indexOf('news_id'), co = head.indexOf('owner'), cs = head.indexOf('status');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]) !== String(a.news_id)) continue;
    if (String(values[i][co]) !== s.u) throw new Error('A találat nem található.');
    sh.getRange(i + 1, cs + 1).setValue(st);
    return { news_id: String(a.news_id), status: st };
  }
  throw new Error('A találat nem található.');
}

/** A prompt változói egy témakörhöz és hívásszámhoz. */
function newsVars_(ss, f, topic, plan, part, days, known) {
  var today = todayStr_();
  var vars = tplPromptVars_(f);
  vars.temakor_nev = topic.nev;
  vars.temakor_leiras = topic.leiras || 'nincs megadva';
  vars.temakor_kapcsolat = topic.kapcsolat_a_temahoz || 'nincs megadva';
  vars.kereses = newsTerms_(f, topic, part, plan.calls).join('; ') || 'nincs megadva';
  vars.kizarasok_tema = (topic.kizarasok || []).join('; ') || 'nincs megadva';
  vars.mai_datum = today;
  vars.legkorabbi = shiftDate_(today, -days);
  vars.napok = String(days);
  vars.darab = String(plan.candidates);
  vars.cel = String(plan.per_call);
  vars.ismert = (known || []).join(' | ');
  return vars;
}

function newsKnownTitles_(ss, who, tplId, topicId) {
  return readTable_(ss, 'news').filter(function (r) { return String(r.owner) === who && String(r.tpl_id) === tplId && String(r.topic_id) === topicId; })
    .slice(-60).map(function (r) { return String(r.title || ''); }).filter(String);
}

/** A saját (vagy admin esetén bármely) sablon, témakör és terv ellenőrzése. */
function newsContext_(ss, s, a, forPreview) {
  var row = readTable_(ss, 'templates').filter(function (r) {
    return a.tpl_id ? String(r.tpl_id) === String(a.tpl_id) : (String(r.owner) === s.u && tplBool_(r.active));
  })[0];
  if (!row || (String(row.owner) !== s.u && !(forPreview && s.r === 'admin'))) throw new Error(a.tpl_id ? 'A sablon nem található.' : 'Nincs aktív sablon. Hozz létre és aktiválj egyet a Kiinduló sablon oldalon.');
  var f = safeJson_(row.fields_json, {});
  var plan = safeJson_(row.plan_json, null);
  if (!plan || !plan.temakorok || !plan.temakorok.length) throw new Error('Ehhez a sablonhoz még nincs témakörterv.');
  var topic = plan.temakorok.filter(function (t) { return t.id === a.topic_id; })[0];
  if (!topic) throw new Error('A témakör nem található.');
  return { row: row, f: f, topic: topic, owner: String(row.owner), tpl_id: String(row.tpl_id) };
}

function newsPartOf_(a, plan) {
  var p = Math.round(Number(a.part));
  return Math.max(1, Math.min(plan.calls, isFinite(p) && p > 0 ? p : 1));
}

/**
 * Kitöltött előnézet: pontosan ez menne a modellnek. Nem hív modellt.
 * args: {tpl_id (alapból az aktív), topic_id, days, part}
 */
function newsPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, a, true);
  var days = newsDays_(ss, a.days);
  var plan = newsPlan_(ss, c.f, c.topic);
  var part = newsPartOf_(a, plan);
  var known = newsKnownTitles_(ss, c.owner, c.tpl_id, c.topic.id);
  var vars = newsVars_(ss, c.f, c.topic, plan, part, days, known);
  var pr = renderPrompt_(ss, 'news_gather', vars);
  var def = PROMPTS.news_gather, cur = getPrompt_(ss, 'news_gather');
  var parts = def.parts.filter(function (p) { return !p.cond || !!String(vars[p.cond] || '').trim(); })
    .map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; });
  return { key: 'news_gather', name: def.name, version: pr.version, system: pr.system, user: pr.user, parts: parts, learned_on: cur.learned_on,
           plan: plan, part: part, days: days, topic: { id: c.topic.id, nev: c.topic.nev }, known_n: known.length };
}

function newsText_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }

/**
 * Egy témakör gyűjtése (egy hívás). args: {tpl_id (alapból az aktív), topic_id, days, part, model}
 * Az eredmény: a bekerült találatok és minden elvetett jelölt az elvetés okával.
 */
function newsGather_(token, args) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, args, false);
  if (c.topic.ki) throw new Error('A(z) "' + c.topic.nev + '" témakör ki van kapcsolva a tervben.');
  var cfg = config_(ss);
  var days = newsDays_(ss, args.days);
  var plan = newsPlan_(ss, c.f, c.topic);
  var part = newsPartOf_(args, plan);
  var today = todayStr_();
  var earliest = shiftDate_(today, -days);
  var known = newsKnownTitles_(ss, s.u, c.tpl_id, c.topic.id);
  var vars = newsVars_(ss, c.f, c.topic, plan, part, days, known);
  var pr = renderPrompt_(ss, 'news_gather', vars);
  var model = pickModel_(args.model, cfg.MODEL_NEWS || 'claude-sonnet-5-5', s);

  var payload = {
    model: model, max_tokens: 14000, system: pr.system, messages: [{ role: 'user', content: pr.user }],
    tools: [
      { type: 'web_search_20250305', name: 'web_search', max_uses: plan.searches },
      { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: plan.fetches, max_content_tokens: 6000 }
    ]
  };
  var runId = 'NR' + Date.now() + Math.floor(Math.random() * 100);
  var res = callClaudeRaw_(ss, s.u, 'hirek:' + c.topic.id, payload);

  var seen = {}, fetched = {};
  (res.body.content || []).forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      b.content.forEach(function (r) { if (r && r.url) seen[normUrl_(r.url)] = true; });
    }
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url) {
      fetched[normUrl_(b.content.url)] = true; seen[normUrl_(b.content.url)] = true;
    }
  });

  var parsed = parseJsonLoose_(res.text);
  var list = (parsed && Array.isArray(parsed.talalatok)) ? parsed.talalatok : [];
  var typeIds = TPL_SOURCE_TYPES.map(function (x) { return x.id; });
  var excl = (c.topic.kizarasok || []).map(function (x) { return String(x).toLowerCase(); }).filter(function (x) { return x.length >= 3; });
  var dropped = [], valid = [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var existing = {};
    readTable_(ss, 'news').forEach(function (x) {
      if (String(x.owner) === s.u && String(x.tpl_id) === c.tpl_id) existing[normUrl_(x.url)] = true;
    });
    list.forEach(function (h, idx) {
      h = h || {};
      var title = newsText_(h.cim, 300), url = String(h.url || '').trim();
      var drop = function (why) { dropped.push({ cim: title || '(cím nélkül)', url: url, ok: why }); };
      if (!title || !url) { drop('hiányos rekord'); return; }
      var u = normUrl_(url);
      if (!seen[u]) { drop('a forrás nem szerepelt a keresési eredményekben'); return; }
      if (existing[u]) { drop('már ismert'); return; }
      var d = String(h.datum || '').trim().slice(0, 10);
      var uncertain = !/^\d{4}-\d{2}-\d{2}$/.test(d);
      if (!uncertain && (d < shiftDate_(earliest, -1) || d > shiftDate_(today, 1))) { drop('időablakon kívül (' + d + ')'); return; }
      var low = title.toLowerCase(), hit = excl.filter(function (x) { return low.indexOf(x) >= 0; })[0];
      if (hit) { drop('kizárás: ' + hit); return; }
      existing[u] = true;
      var extras = (Array.isArray(h.tovabbi_forrasok) ? h.tovabbi_forrasok : []).filter(function (x) {
        return x && x.url && seen[normUrl_(x.url)] && normUrl_(x.url) !== u;
      }).slice(0, 3).map(function (x) { return { title: newsText_(x.forras_nev || x.url, 120), url: String(x.url) }; });
      var rel = Math.max(1, Math.min(5, Math.round(Number(h.relevancia) || 2)));
      valid.push({ ord: idx, rel: rel, row: {
        news_id: 'N' + Date.now() + Math.floor(Math.random() * 1000) + '_' + idx, tpl_id: c.tpl_id, owner: s.u, topic_id: c.topic.id, topic_name: c.topic.nev,
        url: url, source_name: newsText_(h.forras_nev, 120), source_type: typeIds.indexOf(h.tipus) >= 0 ? h.tipus : '', lang: newsText_(h.nyelv, 8).toLowerCase(),
        published: uncertain ? '' : d, date_uncertain: uncertain, title: title, summary: newsText_(h.osszefoglalo, 900), why: newsText_(h.miert_fontos, 600),
        relevance: rel, relevance_reason: newsText_(h.relevancia_indok, 300), extra_sources_json: JSON.stringify(extras), fulltext_ok: !!fetched[u],
        status: 'aktiv', run_id: runId, collected_at: nowStr_() } });
    });
    // A cél feletti jelöltek (tartalék) közül a legkisebb relevanciájúak maradnak ki.
    valid.sort(function (x, y) { return y.rel - x.rel || x.ord - y.ord; });
    var keep = valid.slice(0, plan.per_call);
    valid.slice(plan.per_call).forEach(function (v) { dropped.push({ cim: v.row.title, url: v.row.url, ok: 'a keret felett (alacsonyabb relevancia)' }); });
    var rows = keep.map(function (v) { return v.row; });
    appendRows_(ss, 'news', rows);
    var hidden = rows.filter(function (r) { return Number(r.relevance) <= 1; }).length;
    var note = parsed ? (res.stop !== 'end_turn' ? String(res.stop || '') : '') : 'feldolgozhatatlan válasz';
    var comment = parsed ? newsText_(parsed.megjegyzes, 400) : '';
    appendRow_(ss, 'newsruns', { run_id: runId, tpl_id: c.tpl_id, owner: s.u, topic_id: c.topic.id, topic_name: c.topic.nev, started_at: nowStr_(), days: days, part: part,
      target: plan.per_call, candidates: list.length, added: rows.length, hidden: hidden, dropped_n: dropped.length, dropped_json: JSON.stringify(dropped.slice(0, 40)),
      cost_usd: res.cost, ms: res.ms, model: model, prompt_ver: pr.version, note: [note, comment].filter(String).join(' | ') });
    return { run_id: runId, tpl_id: c.tpl_id, topic_id: c.topic.id, topic_name: c.topic.nev, part: part, calls: plan.calls, days: days, target: plan.per_call,
      candidates: list.length, added: rows.map(newsOut_), hidden: hidden, dropped: dropped, comment: comment, cost_usd: res.cost, ms: res.ms, stop: res.stop,
      prompt_ver: pr.version, raw: parsed ? '' : String(res.text || '').slice(0, 1500) };
  } finally {
    lock.releaseLock();
  }
}
