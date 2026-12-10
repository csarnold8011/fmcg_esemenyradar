/**
 * Eseményradar 2.0: Elemzés és olvasási javaslat (külön fájl: Elemzes.gs, a Sci.gs UTÁN)
 *
 * Az aktív sablon kijelölt témaköreinek már összegyűjtött és AI-val értékelt anyagából (napi hírfolyam, AI mély keresés,
 * tudományos források) EGY modellhívással elemzést készít: helyzetkép, megállapítások és trendek témakörönként, szakirodalmi kép
 * (konszenzus, viták, kutatási rés), a doktori téma szempontjából összekapcsolt jelentés, és kategóriákba rendezett olvasási javaslat.
 *
 * Alapelvek:
 *  - Csak az átadott forráslistára lehet hivatkozni; a sorszámokat a háttér ellenőrzi (mint a régi briefnél, rbRefs_).
 *  - AI-val nem értékelt tételt nem használ, a számukat jelzi (a gyűjtés eredménye így ellenőrzött, nem találgatás).
 *  - Az olvasási javaslat kategóriáinak szabályait a háttér kényszeríti (módszertani: csak tudományos cikk, figyelendő: csak hír).
 *  - A modellhívás a közös callClaudeRaw_ függvényen megy (saját kulcsos mód), és előtte nem ír az adatbázisba.
 *
 * A gyűjtő függvény (anCollect_) közös a Terv.gs-sel: a kutatási terv ugyanezt a forráslistát és számozást használja.
 */

if (typeof PROMPTS.dv_run === 'undefined') throw new Error('Az Elemzes fájlnak a Melyfuras fájl után kell következnie (sorrend: Kód, Kutatoi, Sablon, Hirek, Feed, Sci, Melyfuras, Elemzes, Terv).');

APP_VERSION = '2.0-dev-7';

SCHEMA.analyses = ['an_id', 'tpl_id', 'owner', 'created_at', 'params_json', 'item_count', 'stats_json', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
  'content_json', 'content_json2', 'content_json3'];

CONFIG_V13.push(
  { key: 'MODEL_ANALYSIS', value: 'claude-sonnet-5-5', note: 'Elemzés és kutatási terv: az alapértelmezett modell' },
  { key: 'AN_MAX_ITEMS', value: 60, note: 'Elemzés: legfeljebb ennyi forrás kerül egy elemzésbe vagy tervbe (témakörök között váltogatva)' },
  { key: 'AN_SUMMARY_MAX', value: 450, note: 'Elemzés: egy forrás kivonatából legfeljebb ennyi karaktert kap a modell' }
);

var AN_CELL = 48000;
var AN_MIN_SOURCES = 3;
var AN_ITEMS_HARD_MAX = 80;
var AN_KIND_LABEL = { hir: 'hír (napi hírfolyam)', mely: 'hír (AI mély keresés)', tud: 'tudományos cikk' };
var AN_KIND_ORDER = { hir: 0, mely: 1, tud: 2 };
var AN_NEWS_KINDS = ['hir', 'mely'];
var AN_READ_CATS = [
  { id: 'elso', label: 'Először ezt', min: 0, max: 5 },
  { id: 'modszertani', label: 'Módszertani háttér', min: 0, max: 4 },
  { id: 'figyelendo', label: 'Figyelendő hírek', min: 0, max: 5 },
  { id: 'kesobb', label: 'Később', min: 0, max: 6 }
];

/* =========================================================================
 * Prompt
 * ========================================================================= */

var AN_VARS = {
  idoszak: 'a hírek időablaka',
  temakorok: 'a kijelölt témakörök (azonosító, név, körülírás)',
  osszetetel: 'a forráslista összetétele',
  kuszob: 'a legkisebb AI-relevancia, amellyel egy tétel bekerült',
  darab: 'a források száma',
  forrasok: 'a számozott forráslista (típus, témakör, cím, kiadó, kivonat, AI-indok)',
  melyfuras: 'a hallgató mélyfúrásainak összegzése, változói és nyitott kérdései (vagy: nincs mélyfúrás)'
};

PROMPTS.an_report = {
  name: 'Elemzés: helyzetkép, szakirodalmi kép és olvasási javaslat',
  where: 'Elemzés és olvasási javaslat fül: a kijelölt témakörök AI-val értékelt híreiből és tudományos cikkeiből egy hívásban készül az elemzés. A modell csak a számozott forráslistából dolgozik, nem keres a weben.',
  vars: tplVars_(AN_VARS),
  sample: tplSample_({
    idoszak: 'az elmúlt 14 nap hírei', temakorok: 'K1 | Keresletelőrejelzés a gyorsan forgó termékeknél: gépi tanulásos és idősoros modellek az FMCG-kiskereskedelemben.',
    osszetetel: '1 hír a napi hírfolyamból, 1 tudományos cikk', kuszob: '3', darab: '2', melyfuras: '(nincs mélyfúrás)',
    forrasok: '[1] Típus: hír (napi hírfolyam) | Témakör: Keresletelőrejelzés | AI-relevancia: 4/5\nCím: Az UNFI kiterjeszti az AI-alapú előrejelzést a beszállítókra\nKiadó: Distribution Strategy | Megjelenés: 2026-12-08\nAlap: a cikk szövege alapján\nKivonat: A nagykereskedő a beszállítói hálózatra is kiterjeszti az AI-modellt.\n\n' +
      '[2] Típus: tudományos cikk | Témakör: Keresletelőrejelzés | AI-relevancia: 5/5\nCím: Machine learning for grocery demand forecasting\nSzerzők, folyóirat: Kovács A.; Smith J., Int. J. of Forecasting | Megjelenés: 2024\nAlap: az absztrakt alapján\nKivonat: Gradiens boosting és LSTM összehasonlítása 1200 termék heti eladásain.'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási elemző és témavezetői tanácsadó vagy. Egy gyakorló vezető doktori kutatásához készítesz elemzést a már begyűjtött és értékelt hírekből és tudományos cikkekből. Magyarul írsz. Kizárólag a megadott forráslistából dolgozol: saját tudásból nem adsz hozzá tényt, dátumot vagy számot, és nem hivatkozol másra, mint a listán szereplő tételekre.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat és a forráslista', role: 'user',
      req: ['forrasok', 'temakorok'],
      help: 'A kijelölt témakörök és a számozott forráslista (a küszöböt elérő, AI-val értékelt tételek) a gyűjtött anyagból kerülnek ide.',
      text: [
        'Feladat: készíts elemzést és olvasási javaslatot a doktori téma szempontjából az alábbi forrásokból.',
        'Időszak: {{idoszak}}.',
        'A források összetétele: {{osszetetel}} (legalább {{kuszob}}/5 AI-relevanciájú tételek).',
        '',
        'Az elemzés témakörei:',
        '{{temakorok}}',
        '',
        'Forráslista ({{darab}} tétel):',
        '{{forrasok}}',
        '',
        'Mélyfúrások (a hallgató által kijelölt tételek mélyebb elemzése; ezt is építsd be a megállapításokba, a szakirodalmi képbe és a doktori témának szóló részbe, a hivatkozásokat a forráslista sorszámaival add meg):',
        '{{melyfuras}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Minden konkrét megállapításhoz add meg a forrásokat a forráslista sorszámaival (a "forrasok" mezőkben számok). Ha egy témakörhöz kevés forrás van, azt írd le, ne tölts ki üres helyet általánosságokkal.',
        '2. A hírek a jelenlegi fejleményeket mutatják, a tudományos cikkek a kutatás állapotát. Tartsd őket külön, és a "doktori_temanak" részben kapcsold össze: melyik fejlemény mitől teszi időszerűvé a kutatási kérdést, vagy melyik kutatási eredmény ad keretet a fejleményhez. A "hir_forrasok" csak hírek, a "tud_forrasok" csak tudományos cikkek sorszámait tartalmazhatja.',
        '3. A szakirodalmi kép kizárólag a tudományos cikkek kivonataira épül. Konszenzus: több forrás ugyanazt találja. Vita: a források ellentmondanak egymásnak, vagy eltérő módszerrel eltérő eredményt adnak. Kutatási rés: olyan kérdés, módszer, adat vagy kontextus, amelyet a források alapján még nem vizsgáltak, vagy amelyről ellentmondó eredmények vannak. Az, hogy egy téma nem szerepel a listán, önmagában nem rés, mert a lista csak a begyűjtött anyag. Ha nincs tudományos forrás a listán, a három lista legyen üres, és a korlátoknál jelezd.',
        '4. Trendet csak akkor állíts, ha legalább két forrás támasztja alá. Az absztraktban vagy a cikk szövegében nem szereplő részleteket (minta, módszer, eredmény) ne feltételezd.',
        '5. Az egyes részek terjedelme: helyzetkép 5-8 mondat; témakörönként 2-5 megállapítás; konszenzus, vita és rés külön-külön legfeljebb 4 tétel; a doktori témának szóló részben 3-6 szempont.',
        '6. ' + 'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'olvasas', label: '5. Az olvasási javaslat szabályai', role: 'system',
      text: [
        'Az olvasási javaslat a hallgató idejének beosztását szolgálja. Négy kategória van, a tételek sorrendje a javasolt olvasási sorrend:',
        '- "elso" (Először ezt): 3-5 tétel, a doktori témához legközelebb álló, legtöbbet adó anyag, hír és cikk vegyesen lehet.',
        '- "modszertani" (Módszertani háttér): 2-4 tétel, KIZÁRÓLAG tudományos cikk, amelyből az adatot, a modellt vagy a mérést érdemes megtanulni, akkor is, ha a témája kicsit tágabb.',
        '- "figyelendo" (Figyelendő hírek): 2-5 tétel, KIZÁRÓLAG hír, amelynek folytatását követni érdemes (döntés, szabályozás, bejelentett lépés).',
        '- "kesobb" (Később): 0-6 hasznos, de nem sürgős tétel.',
        'Egy forrás csak egy kategóriában szerepelhet. Minden tételnél: "forras" (sorszám), "indoklas" (1-2 mondat: miért ebbe a kategóriába és erre a helyre kerül), "mit_keress" (1 mondat: milyen konkrét kérdésre, adatra vagy módszerre figyeljen olvasás közben).'
      ].join('\n') },
    { id: 'kizarasok', label: '6. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Ilyen témájú megállapítást ne tegyél.',
        'A források egy része ettől függetlenül szerepelhet a listán; ha egy tétel lényegében a kizárt témáról szól, ne építs rá megállapítást, és ne ajánld olvasásra.'
      ].join('\n') },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben (a forrasok mezők a forráslista sorszámait tartalmazó számtömbök):',
        '{"cim":string,"helyzetkep":string,' +
        '"temakorok":[{"temakor_id":string (a megadott azonosító),"megallapitasok":[{"megallapitas":string,"forrasok":[szám]}],"trend":string (1-2 mondat, vagy üres),"trend_forrasok":[szám]}],' +
        '"szakirodalmi_kep":{"konszenzus":[{"allitas":string,"forrasok":[szám]}],"vitak":[{"vita":string,"forrasok":[szám]}],"kutatasi_res":[{"res":string,"indoklas":string,"forrasok":[szám]}]},' +
        '"doktori_temanak":[{"szempont":string (rövid cím),"jelentes":string (2-3 mondat),"hir_forrasok":[szám],"tud_forrasok":[szám]}],' +
        '"olvasasi_javaslat":{"elso":[{"forras":szám,"indoklas":string,"mit_keress":string}],"modszertani":[...],"figyelendo":[...],"kesobb":[...]},' +
        '"korlatok":string (2-4 mondat: mennyire szilárd a forrásbázis, mi hiányzik belőle)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('an_report');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.anMeta = function (t, a) { return anMeta_(t, a); };
ACTIONS.anStats = function (t, a) { return anStats_(t, a); };
ACTIONS.anPreview = function (t, a) { return anPreview_(t, a); };
ACTIONS.anRun = function (t, a) { return anRun_(t, a); };
ACTIONS.anGet = function (t, a) { return anGet_(t, a); };
ACTIONS.anList = function (t, a) { return anList_(t, a); };

/* =========================================================================
 * Közös segédfüggvények (a Terv.gs is használja)
 * ========================================================================= */

function anInt_(v, lo, hi, dflt) {
  var n = Math.round(Number(v));
  if (!isFinite(n)) n = dflt;
  return Math.max(lo, Math.min(hi, n));
}
function anBool_(v, dflt) { return v === undefined || v === null || v === '' ? dflt : (v === true || String(v).toLowerCase() === 'true'); }
function anText_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
function anArr_(x, n, len) { return (Array.isArray(x) ? x : (x ? [x] : [])).map(function (v) { return anText_(v, len || 400); }).filter(String).slice(0, n); }

/** Az elemzés és a terv szűrőbeállításai (a kérésből, ellenőrizve). */
function anOpts_(ss, a) {
  a = a || {};
  var hard = Math.min(AN_ITEMS_HARD_MAX, Number(cfgVal_(ss, 'AN_MAX_ITEMS', 60)) || 60);
  return {
    minRel: anInt_(a.min_rel, 1, 5, 3), days: anInt_(a.days, 1, 90, 14),
    runs: anRunIds_(a.run_ids), dives: anBool_(a.use_dives, true), feed: anBool_(a.use_feed, true), sci: anBool_(a.use_sci, true), deep: anBool_(a.use_deep, false), onlyRead: anBool_(a.only_read, false),
    max: anInt_(a.max_items, 10, hard, Math.min(hard, 60)), maxCap: hard
  };
}

/** A saját sablon (tpl_id vagy az aktív) és témakörterve; az elemzés mindig a saját anyagból készül. */
function anTplCtx_(ss, s, a) {
  var row = readTable_(ss, 'templates').filter(function (r) {
    return a && a.tpl_id ? String(r.tpl_id) === String(a.tpl_id) : (String(r.owner) === s.u && tplBool_(r.active));
  })[0];
  if (!row || String(row.owner) !== s.u) throw new Error(a && a.tpl_id ? 'A sablon nem található.' : 'Nincs aktív sablonod. Hozz létre és aktiválj egyet a Kiinduló sablon oldalon.');
  var f = safeJson_(row.fields_json, {});
  var plan = safeJson_(row.plan_json, null);
  if (!plan || !plan.temakorok || !plan.temakorok.length) throw new Error('Ehhez a sablonhoz még nincs témakörterv.');
  return { row: row, f: f, plan: plan, tpl_id: String(row.tpl_id), owner: String(row.owner) };
}

/** A kijelölt témakörök azonosítói: a kérésből (ellenőrizve), ennek hiányában az összes bekapcsolt. */
function anTopicIds_(ctx, given) {
  var all = ctx.plan.temakorok.filter(function (t) { return !t.ki; }).map(function (t) { return t.id; });
  var ids = Array.isArray(given) ? given.map(String).filter(function (id, i, arr) { return all.indexOf(id) >= 0 && arr.indexOf(id) === i; }) : all;
  if (!ids.length) throw new Error('Jelölj ki legalább egy bekapcsolt témakört.');
  return ids;
}

/** A kijelölt gyűjtési körök azonosítói (üres: minden kör). */
function anRunIds_(v) {
  var seen = {};
  return (Array.isArray(v) ? v : []).map(String).filter(function (id) { if (!id || id.length > 60 || seen[id]) return false; seen[id] = true; return true; }).slice(0, 80);
}

/**
 * A sablon gyűjtési körei (napi hírfolyam, AI mély keresés, tudományos keresés), legfrissebb elöl. Egy tétel annak a körnek számít, amelyik először
 * megtalálta (az ismétlődést a gyűjtés kiszűri), ezért egy későbbi kör csak az újonnan hozott tételeket tartalmazza.
 */
function anRunsList_(ss, owner, tplId) {
  var out = [], mine = function (r) { return String(r.owner) === owner && String(r.tpl_id) === String(tplId); };
  readTable_(ss, 'feedruns').forEach(function (r) {
    if (!mine(r)) return;
    out.push({ run_id: String(r.run_id), kind: 'hir', started_at: String(r.started_at), what: (Number(r.topics) || 0) + ' témakör' + (String(r.trigger) === 'kezi' || !String(r.trigger) ? '' : ', ütemezett'), added: Number(r.added) || 0 });
  });
  readTable_(ss, 'newsruns').forEach(function (r) {
    if (!mine(r)) return;
    out.push({ run_id: String(r.run_id), kind: 'mely', started_at: String(r.started_at), what: String(r.topic_name || ''), added: Number(r.added) || 0 });
  });
  readTable_(ss, 'sciruns').forEach(function (r) {
    if (!mine(r)) return;
    out.push({ run_id: String(r.run_id), kind: 'tud', started_at: String(r.started_at), what: String(r.topic_name || ''), added: Number(r.added) || 0 });
  });
  out.sort(function (x, y) { return x.started_at < y.started_at ? 1 : (x.started_at > y.started_at ? -1 : 0); });
  return out.filter(function (x) { return x.added > 0; }).slice(0, 60);
}

function anDate_(v) { var d = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ''; }

/**
 * A forráslista összeállítása a gyűjtött és értékelt anyagból. Nem hív modellt.
 * Visszaadja: sources (számozott, a felület és a modell is ezt használja), stats (mi került be, mi maradt ki és miért).
 */
function anCollect_(ss, owner, ctx, topicIds, o) {
  var today = todayStr_(), from = shiftDate_(today, -o.days), summaryMax = Number(cfgVal_(ss, 'AN_SUMMARY_MAX', 450)) || 450;
  var topics = ctx.plan.temakorok.filter(function (t) { return topicIds.indexOf(t.id) >= 0; });
  var tIndex = {}, tName = {};
  topics.forEach(function (t, i) { tIndex[t.id] = i; tName[t.id] = t.nev; });
  var runSet = null;
  if (o.runs && o.runs.length) { runSet = {}; o.runs.forEach(function (id) { runSet[id] = true; }); }
  var mine = function (r) { return String(r.owner) === owner && String(r.tpl_id) === ctx.tpl_id && tIndex[String(r.topic_id)] !== undefined && String(r.status) !== 'elvetett' && (!runSet || runSet[String(r.run_id)]); };
  var stat = function () { return { total: 0, used: 0, unrated: 0, low: 0, old: 0, unread: 0 }; };
  var stats = { feed: stat(), sci: stat(), news: stat() };
  var cands = [];

  if (o.feed) {
    readTable_(ss, 'feed').forEach(function (r) {
      if (!mine(r) || (o.only && !o.only['hir:' + String(r.feed_id)])) return;
      var st = stats.feed; st.total++;
      var rel = r.ai_rel === '' || r.ai_rel == null ? 0 : Number(r.ai_rel) || 0;
      if (!rel) { st.unrated++; return; }
      if (rel < o.minRel) { st.low++; return; }
      var date = anDate_(r.published);
      if (date && date < from) { st.old++; return; }
      var read = String(r.deep_ok) === 'igen' && !!String(r.deep_summary || '').trim();
      if (o.onlyRead && !read) { st.unread++; return; }
      st.used++;
      cands.push({ kind: 'hir', id: String(r.feed_id), topic_id: String(r.topic_id), rel: rel, date: date,
        title: anText_(r.ai_title_hu || r.title, 300), title_orig: anText_(r.title, 300), org: anText_(r.source_name, 120),
        url: String((read && r.deep_url) || r.url || ''), basis: read ? 'a cikk szövege alapján' : 'csak a cím és a hírgyűjtő kivonata alapján',
        sum: anText_(read ? r.deep_summary : r.snippet, summaryMax), why: anText_(r.ai_why || r.ai_reason, 300) });
    });
  }
  if (o.deep) {
    readTable_(ss, 'news').forEach(function (r) {
      if (!mine(r) || (o.only && !o.only['mely:' + String(r.news_id)])) return;
      var st = stats.news; st.total++;
      var rel = Number(r.relevance) || 1;
      if (rel < o.minRel) { st.low++; return; }
      var date = anDate_(r.published), unc = newsBool_(r.date_uncertain);
      if (date && !unc && date < from) { st.old++; return; }
      st.used++;
      cands.push({ kind: 'mely', id: String(r.news_id), topic_id: String(r.topic_id), rel: rel, date: date, title: anText_(r.title, 300), title_orig: '',
        org: anText_(r.source_name, 120), url: String(r.url || ''), basis: 'a modell webes olvasása alapján' + (unc ? ' (a megjelenés dátuma bizonytalan)' : ''),
        sum: anText_(r.summary, summaryMax), why: anText_(r.why || r.relevance_reason, 300) });
    });
  }
  if (o.sci) {
    readTable_(ss, 'sci').forEach(function (r) {
      if (!mine(r) || (o.only && !o.only['tud:' + String(r.sci_id)])) return;
      var st = stats.sci; st.total++;
      var rel = r.ai_rel === '' || r.ai_rel == null ? 0 : Number(r.ai_rel) || 0;
      if (!rel) { st.unrated++; return; }
      if (rel < o.minRel) { st.low++; return; }
      var ai = safeJson_(r.ai_json, null) || {}, noAbs = !!ai.absztrakt_nelkul;
      var miss = ai.nem_derul_ki || [];
      var pick = function (k) { return miss.indexOf(k) >= 0 ? '' : anText_(Array.isArray(ai[k]) ? ai[k].join('; ') : ai[k], 300); };
      st.used++;
      cands.push({ kind: 'tud', id: String(r.sci_id), topic_id: String(r.topic_id), rel: rel, date: anDate_(r.pub_date) || (Number(r.year) ? String(Number(r.year)) : ''),
        title: anText_(ai.cim_hu || r.title, 300), title_orig: anText_(r.title, 300), org: anText_(String(r.authors || '').split(';').slice(0, 3).join(';') + (r.venue ? ', ' + r.venue : ''), 200),
        url: String(r.doi) ? 'https://doi.org/' + String(r.doi) : String(r.oa_url || ''),
        basis: noAbs ? 'absztrakt nélkül, csak a cím alapján' : 'az absztrakt alapján',
        sum: anText_(ai.osszefoglalo, summaryMax), why: anText_(ai.miert_fontos, 300), goal: pick('kutatasi_cel'), method: pick('adat_modszertan'), findings: pick('fobb_megallapitasok') });
    });
  }

  // Válogatás: témakörönként a legjobb tételek, a témakörök között váltogatva (egy témakör se nyomja el a többit).
  var byTopic = {};
  cands.forEach(function (c) { (byTopic[c.topic_id] = byTopic[c.topic_id] || []).push(c); });
  Object.keys(byTopic).forEach(function (k) {
    byTopic[k].sort(function (x, y) { return y.rel - x.rel || (x.date < y.date ? 1 : (x.date > y.date ? -1 : 0)); });
  });
  var picked = [], pos = 0, more = true;
  while (more && picked.length < o.max) {
    more = false;
    for (var i = 0; i < topics.length && picked.length < o.max; i++) {
      var list = byTopic[topics[i].id] || [];
      if (pos < list.length) { picked.push(list[pos]); more = true; }
    }
    pos++;
  }
  var cut = cands.length - picked.length;
  picked.sort(function (x, y) {
    return AN_KIND_ORDER[x.kind] - AN_KIND_ORDER[y.kind] || tIndex[x.topic_id] - tIndex[y.topic_id] || y.rel - x.rel || (x.date < y.date ? 1 : (x.date > y.date ? -1 : 0));
  });
  var sources = picked.map(function (c, i) {
    var x = { n: i + 1, kind: c.kind, ref: c.id, topic_id: c.topic_id, topic: tName[c.topic_id] || '', rel: c.rel, date: c.date, title: c.title, title_orig: c.title_orig,
      org: c.org, url: c.url, basis: c.basis, sum: c.sum, why: c.why };
    if (c.kind === 'tud') { x.goal = c.goal; x.method = c.method; x.findings = c.findings; }
    return x;
  });
  return { sources: sources, stats: stats, cut: cut, topics: topics, from: from, today: today };
}

function anSourcesText_(sources) {
  return sources.map(function (x) {
    var lines = ['[' + x.n + '] Típus: ' + AN_KIND_LABEL[x.kind] + ' | Témakör: ' + x.topic + ' | AI-relevancia: ' + x.rel + '/5',
      'Cím: ' + x.title + (x.title_orig && x.title_orig !== x.title ? ' (eredeti: ' + x.title_orig + ')' : ''),
      (x.kind === 'tud' ? 'Szerzők, folyóirat: ' : 'Kiadó: ') + (x.org || 'nincs megadva') + ' | Megjelenés: ' + (x.date || 'nincs megadva'),
      'Alap: ' + x.basis];
    if (x.sum) lines.push('Kivonat: ' + x.sum);
    if (x.why) lines.push('Miért fontos a hallgatónak: ' + x.why);
    if (x.goal) lines.push('Kutatási cél: ' + x.goal);
    if (x.method) lines.push('Adat és módszertan: ' + x.method);
    if (x.findings) lines.push('Főbb megállapítások: ' + x.findings);
    return lines.join('\n');
  }).join('\n\n');
}

function anCompositionText_(sources) {
  var n = { hir: 0, mely: 0, tud: 0 };
  sources.forEach(function (x) { n[x.kind]++; });
  var parts = [];
  if (n.hir) parts.push(n.hir + ' hír a napi hírfolyamból');
  if (n.mely) parts.push(n.mely + ' hír az AI mély keresésből');
  if (n.tud) parts.push(n.tud + ' tudományos cikk');
  return parts.join(', ') || 'nincs forrás';
}

function anVars_(ctx, col, o, dv) {
  var vars = tplPromptVars_(ctx.f);
  vars.idoszak = o.feed || o.deep ? 'a hírek az elmúlt ' + o.days + ' napból (' + col.from + ' és ' + col.today + ' között) valók; a tudományos cikkeknél az időablak nem szűr' : 'nincs hír a listán, csak tudományos cikkek';
  vars.temakorok = col.topics.map(function (t) { return t.id + ' | ' + t.nev + (t.leiras ? ': ' + t.leiras : ''); }).join('\n');
  vars.osszetetel = anCompositionText_(col.sources);
  vars.kuszob = String(o.minRel);
  vars.darab = String(col.sources.length);
  vars.forrasok = col.sources.length ? anSourcesText_(col.sources) : '(a beállított szűrőkkel nincs forrás)';
  vars.melyfuras = dv && dv.count ? dv.text : '(nincs mélyfúrás, vagy a mélyfúrások felhasználása ki van kapcsolva)';
  return vars;
}

/** A forrásbázis jelentése a felületnek: mi került be, mi maradt ki és miért. */
function anStatsOut_(col) {
  var st = col.stats;
  return { feed: st.feed, sci: st.sci, news: st.news, used: col.sources.length, cut: col.cut,
    items: col.sources.map(function (x) { return { n: x.n, kind: x.kind, ref: x.ref, topic: x.topic, title: x.title, rel: x.rel, date: x.date, basis: x.basis }; }) };
}

/** Három cellába tördelt JSON-tárolás (egy cella legfeljebb 50 000 karakter). */
function anCells_(obj) {
  var str = JSON.stringify(obj);
  if (str.length > AN_CELL * 3) throw new Error('Az eredmény túl nagy a tároláshoz. Szűkítsd a forrásokat (kevesebb forrás vagy magasabb relevanciaküszöb).');
  return { content_json: str.slice(0, AN_CELL), content_json2: str.slice(AN_CELL, AN_CELL * 2), content_json3: str.slice(AN_CELL * 2) };
}
function anJoin_(r) { return safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), {}); }

/** Elemzés beolvasása: a készítő vagy az admin láthatja. */
function anRead_(ss, s, id) {
  var row = readTable_(ss, 'analyses').filter(function (r) { return String(r.an_id) === String(id); })[0];
  if (!row || (String(row.owner) !== s.u && s.r !== 'admin')) throw new Error('Az elemzés nem található.');
  return row;
}

function anSummary_(r) {
  return { an_id: String(r.an_id), tpl_id: String(r.tpl_id), owner: String(r.owner), created_at: String(r.created_at), params: safeJson_(r.params_json, {}),
    item_count: Number(r.item_count) || 0, stats: safeJson_(r.stats_json, {}), model: String(r.model || ''), prompt_ver: r.prompt_ver, cost_usd: Number(r.cost_usd) || 0, ms: Number(r.ms) || 0 };
}

/* =========================================================================
 * Meta, statisztika, előnézet
 * ========================================================================= */

function anMeta_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  var out = { user: s.u, owner: o.who, readonly: o.who !== s.u, models: MODELS, defaultModel: cfgVal_(ss, 'MODEL_ANALYSIS', 'claude-sonnet-5-5'),
    defaults: anOpts_(ss, {}), minSources: AN_MIN_SOURCES, readCats: AN_READ_CATS, tpl: null, runs: [] };
  if (o.row) {
    out.runs = anRunsList_(ss, o.who, String(o.row.tpl_id));
    var plan = safeJson_(o.row.plan_json, null);
    out.tpl = { tpl_id: String(o.row.tpl_id), name: String(o.row.name || ''), has_plan: !!(plan && plan.temakorok && plan.temakorok.length),
      topics: ((plan && plan.temakorok) || []).map(function (t) { return { id: t.id, nev: t.nev, ki: !!t.ki }; }) };
  }
  return out;
}

/** args: {tpl_id, topic_ids, min_rel, days, use_feed, use_sci, use_deep, only_read, max_items}: mit használna az elemzés. Nem hív modellt. */
function anStats_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a), o = anOpts_(ss, a);
  var col = anCollect_(ss, s.u, ctx, anTopicIds_(ctx, a.topic_ids), o);
  var out = anStatsOut_(col);
  out.dives = dvForAnalysis_(ss, s.u, ctx.tpl_id, col.sources).count;
  out.use_dives = o.dives;
  return out;
}

/** Kitöltött előnézet: pontosan ez menne a modellnek. Nem hív modellt. */
function anPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a), o = anOpts_(ss, a);
  var col = anCollect_(ss, s.u, ctx, anTopicIds_(ctx, a.topic_ids), o);
  var pr = renderPrompt_(ss, 'an_report', anVars_(ctx, col, o, o.dives ? dvForAnalysis_(ss, s.u, ctx.tpl_id, col.sources) : null));
  var def = PROMPTS.an_report, cur = getPrompt_(ss, 'an_report');
  return { key: 'an_report', name: def.name, version: pr.version, system: pr.system, user: pr.user, learned_on: cur.learned_on, sources: col.sources.length,
    parts: def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; }) };
}

/* =========================================================================
 * Az elemzés
 * ========================================================================= */

/** A modell válaszának ellenőrzése és tisztítása; a hivatkozások csak létező, a kategóriának megfelelő forrásokra mutathatnak. */
function anClean_(p, sources, topics) {
  var n = sources.length, kindOf = {};
  sources.forEach(function (x) { kindOf[x.n] = x.kind; });
  var refs = function (arr, kinds) {
    return rbRefs_(arr, n).filter(function (k) { return !kinds || kinds.indexOf(kindOf[k]) >= 0; });
  };
  var dropped = 0;
  var tmap = {};
  topics.forEach(function (t) { tmap[t.id] = t; });
  var seenTopic = {};
  var temakorok = (Array.isArray(p.temakorok) ? p.temakorok : []).filter(function (t) {
    if (!t || !tmap[String(t.temakor_id)] || seenTopic[String(t.temakor_id)]) return false;
    seenTopic[String(t.temakor_id)] = true; return true;
  }).map(function (t) {
    var tr = anText_(t.trend, 500), trRefs = refs(t.trend_forrasok);
    return { temakor_id: String(t.temakor_id), temakor: tmap[String(t.temakor_id)].nev,
      megallapitasok: (Array.isArray(t.megallapitasok) ? t.megallapitasok : []).filter(function (m) { return m && anText_(m.megallapitas, 20); }).slice(0, 6)
        .map(function (m) { return { megallapitas: anText_(m.megallapitas, 700), forrasok: refs(m.forrasok) }; }),
      trend: trRefs.length >= 2 ? tr : '', trend_forrasok: trRefs.length >= 2 ? trRefs : [], _trend_elvetve: !!tr && trRefs.length < 2 };
  });
  var sk = p.szakirodalmi_kep || {};
  var tudOnly = ['tud'];
  var lit = {
    konszenzus: (Array.isArray(sk.konszenzus) ? sk.konszenzus : []).filter(function (x) { return x && anText_(x.allitas, 5); }).slice(0, 4)
      .map(function (x) { return { allitas: anText_(x.allitas, 600), forrasok: refs(x.forrasok, tudOnly) }; }),
    vitak: (Array.isArray(sk.vitak) ? sk.vitak : []).filter(function (x) { return x && anText_(x.vita, 5); }).slice(0, 4)
      .map(function (x) { return { vita: anText_(x.vita, 600), forrasok: refs(x.forrasok, tudOnly) }; }),
    kutatasi_res: (Array.isArray(sk.kutatasi_res) ? sk.kutatasi_res : []).filter(function (x) { return x && anText_(x.res, 5); }).slice(0, 4)
      .map(function (x) { return { res: anText_(x.res, 500), indoklas: anText_(x.indoklas, 600), forrasok: refs(x.forrasok) }; })
  };
  var dt = (Array.isArray(p.doktori_temanak) ? p.doktori_temanak : []).filter(function (x) { return x && anText_(x.jelentes, 5); }).slice(0, 7).map(function (x) {
    return { szempont: anText_(x.szempont, 120), jelentes: anText_(x.jelentes, 900), hir_forrasok: refs(x.hir_forrasok, AN_NEWS_KINDS), tud_forrasok: refs(x.tud_forrasok, tudOnly) };
  });
  var used = {}, read = {}, rj = p.olvasasi_javaslat || {};
  var allowed = { elso: null, modszertani: ['tud'], figyelendo: AN_NEWS_KINDS, kesobb: null };
  AN_READ_CATS.forEach(function (cat) {
    var out = [];
    (Array.isArray(rj[cat.id]) ? rj[cat.id] : []).forEach(function (it) {
      if (!it) return;
      var k = Math.round(Number(it.forras));
      if (!(k >= 1 && k <= n) || used[k]) { dropped++; return; }
      if (allowed[cat.id] && allowed[cat.id].indexOf(kindOf[k]) < 0) { dropped++; return; }
      if (out.length >= cat.max) { dropped++; return; }
      used[k] = true;
      out.push({ forras: k, indoklas: anText_(it.indoklas, 500), mit_keress: anText_(it.mit_keress, 400) });
    });
    read[cat.id] = out;
  });
  return { cim: anText_(p.cim, 200) || 'Elemzés és olvasási javaslat', helyzetkep: anText_(p.helyzetkep, 2500), temakorok: temakorok, szakirodalmi_kep: lit,
    doktori_temanak: dt, olvasasi_javaslat: read, korlatok: anText_(p.korlatok, 1500), _elvetett_olvasasi: dropped };
}

/**
 * args: {tpl_id, topic_ids, min_rel, days, use_feed, use_sci, use_deep, only_read, max_items, model}
 * Egy modellhívás. Az eredmény a forráslistával együtt az `analyses` lapra kerül.
 */
function anRun_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a), o = anOpts_(ss, a), ids = anTopicIds_(ctx, a.topic_ids);
  var col = anCollect_(ss, s.u, ctx, ids, o);
  if (col.sources.length < AN_MIN_SOURCES) {
    var st = col.stats, wait = st.feed.unrated + st.sci.unrated;
    throw new Error('Az elemzéshez legalább ' + AN_MIN_SOURCES + ' AI-val értékelt forrás kell, a beállításokkal ' + col.sources.length + ' van.' +
      (wait ? ' ' + wait + ' tétel még nincs AI-val értékelve (a Hírek és szakmai források fülön az AI-válogatással és az Elolvasással lehet őket értékelni).' : ' Gyűjts több anyagot, vagy csökkentsd a relevanciaküszöböt, illetve növeld az időablakot.'));
  }
  var cfg = config_(ss);
  var dv = o.dives ? dvForAnalysis_(ss, s.u, ctx.tpl_id, col.sources) : null;
  var pr = renderPrompt_(ss, 'an_report', anVars_(ctx, col, o, dv));
  var model = pickModel_(a.model, cfg.MODEL_ANALYSIS || 'claude-sonnet-5-5', s);
  var payload = { model: model, max_tokens: 14000, system: pr.system, messages: [{ role: 'user', content: pr.user }] };
  var res = callClaudeRaw_(ss, s.u, 'elemzes', payload);
  var p = parseJsonLoose_(res.text);
  if (!p || !p.helyzetkep) {
    throw new Error('Az elemzés nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra' + (res.stop === 'max_tokens' ? ', kevesebb forrással vagy témakörrel.' : '.'));
  }
  var report = anClean_(p, col.sources, col.topics);
  report._csonka = res.stop === 'max_tokens';
  report.melyfuras = dv ? dv.snapshots : [];
  var id = 'AN' + Date.now() + Math.floor(Math.random() * 100), at = nowStr_();
  var params = { topic_ids: ids, min_rel: o.minRel, days: o.days, use_feed: o.feed, use_sci: o.sci, use_deep: o.deep, only_read: o.onlyRead, run_ids: o.runs, use_dives: o.dives, dive_count: dv ? dv.count : 0, max_items: o.max, cut: col.cut };
  var stats = anStatsOut_(col); delete stats.items;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRow_(ss, 'analyses', Object.assign({ an_id: id, tpl_id: ctx.tpl_id, owner: s.u, created_at: at, params_json: JSON.stringify(params), item_count: col.sources.length,
      stats_json: JSON.stringify(stats), model: model, prompt_ver: pr.version, ok: true, cost_usd: res.cost, ms: res.ms }, anCells_({ report: report, sources: col.sources })));
  } finally { lock.releaseLock(); }
  return { an: anSummary_({ an_id: id, tpl_id: ctx.tpl_id, owner: s.u, created_at: at, params_json: JSON.stringify(params), item_count: col.sources.length, stats_json: JSON.stringify(stats),
    model: model, prompt_ver: pr.version, cost_usd: res.cost, ms: res.ms }), report: report, sources: col.sources };
}

/** args: {an_id}: az elemzés és a forráslistája. Nem hív modellt. */
function anGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = anRead_(ss, s, a.an_id), c = anJoin_(row);
  return { an: anSummary_(row), report: c.report || null, sources: c.sources || [] };
}

function anList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, items: [] };
  var id = String(o.row.tpl_id);
  var rows = readTable_(ss, 'analyses').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.created_at) < String(y.created_at) ? 1 : -1; }).slice(0, 30);
  return { owner: o.who, readonly: o.who !== s.u, items: rows.map(function (r) {
    var c = anJoin_(r), x = anSummary_(r);
    x.cim = (c.report && c.report.cim) || '';
    return x;
  }) };
}
