/**
 * Eseményradar 2.0: Tudományos források (OpenAlex) (külön fájl: Sci.gs, a Hirek.gs és a Feed.gs UTÁN)
 *
 * A sablon témaköreinek OpenAlex-kifejezéseivel (szerkeszthetők) témakörönként lekérdezi az OpenAlex-et, szűrőkkel
 * (időtáv, cikktípus, szabad hozzáférés, minimum hivatkozásszám, nyelv), és a `sci` lapra menti az eredményt.
 * A lekérdezés AI nélkül, ingyen fut. Nem admin munkamenetben a böngésző kérdezi az OpenAlex-et (a kulcsot sem
 * a szerver adja, kulcs nélkül is megy), ez ugyanaz a delegált lépés, mint az 1.5-ös Kód.gs oaFetchAll_ függvényében.
 * Az AI-válogatás igény szerint, a hallgató kulcsával fut, kizárólag az absztraktból dolgozik, és strukturált mezőket ad.
 */

if (typeof PROMPTS.news_gather === 'undefined') throw new Error('A Sci fájlnak a Hirek fájl után kell következnie (a szerkesztőben húzd lejjebb).');
if (typeof PROMPTS.feed_rank === 'undefined') throw new Error('A Sci fájlnak a Feed fájl után kell következnie (a szerkesztőben húzd lejjebb).');

APP_VERSION = '2.0-dev-6';

SCHEMA.sci = ['sci_id', 'tpl_id', 'owner', 'topic_id', 'topic_name', 'oa_id', 'doi', 'title', 'authors', 'venue', 'year', 'pub_date', 'type', 'cited',
  'is_oa', 'oa_url', 'lang', 'abstract', 'terms', 'rank', 'status', 'run_id', 'found_at', 'ai_rel', 'ai_json', 'ai_model', 'ai_at'];
SCHEMA.sciruns = ['run_id', 'tpl_id', 'owner', 'started_at', 'topic_id', 'topic_name', 'terms_json', 'filters_json', 'per_topic', 'fetched', 'added', 'dup', 'errors', 'ms', 'note'];

CONFIG_V13.push(
  { key: 'MODEL_SCI', value: 'claude-haiku-5-5', note: 'Tudományos források: az AI-válogatás alapértelmezett modellje (csak az absztraktot kapja)' },
  { key: 'SCI_ABSTRACT_MAX', value: 1800, note: 'Tudományos források: egy absztraktból legfeljebb ennyi karaktert tárol és ad a modellnek' }
);

var SCI_PER_MIN = 20;
var SCI_PER_MAX = 50;
var SCI_PER_DEFAULT = 25;
var SCI_YEARS_MAX = 5;
var SCI_TERMS_MAX = 6;
var SCI_RANK_BATCH = 8;
var SCI_TYPES = [
  { id: 'article', label: 'folyóiratcikk' }, { id: 'review', label: 'áttekintő cikk (review)' }, { id: 'preprint', label: 'preprint' },
  { id: 'book-chapter', label: 'könyvfejezet' }, { id: 'book', label: 'könyv' }, { id: 'dissertation', label: 'disszertáció' }
];
var SCI_TYPES_DEFAULT = ['article', 'review'];
var SCI_LANGS = [{ id: '', label: 'bármely nyelv' }, { id: 'en', label: 'angol' }, { id: 'hu', label: 'magyar' }, { id: 'de', label: 'német' }];
var SCI_FIELDS = ['kutatasi_cel', 'kutatasi_kerdesek', 'minta', 'foldrajzi_scope', 'adat_modszertan', 'fobb_megallapitasok'];

/* =========================================================================
 * Prompt: AI-válogatás az absztraktból
 * ========================================================================= */

PROMPTS.sci_rank = {
  name: 'Tudományos források: AI-válogatás az absztraktból',
  where: 'Hírek és szakmai források, Tudományos források: a letöltött OpenAlex-cikkeket az absztraktjuk alapján értékeli a hallgató doktori témája szempontjából, és strukturált kivonatot ad (cél, kérdések, minta, földrajzi kör, adat és módszertan, főbb megállapítások). Nem keres a weben, csak az absztraktból dolgozik.',
  vars: tplVars_({
    temakor_nev: 'a témakör neve', temakor_leiras: 'a témakör körülírása', temakor_kapcsolat: 'a témakör kapcsolata a doktori témához',
    kizarasok_tema: 'a témakör saját kizárásai', jeloltek: 'az értékelendő cikkek (azonosító, cím, szerzők, folyóirat, év, típus, hivatkozások, absztrakt)', darab: 'a cikkek száma'
  }),
  sample: tplSample_({
    temakor_nev: 'Keresletelőrejelzés a gyorsan forgó termékeknél', temakor_leiras: 'Gépi tanulásos és idősoros modellek az FMCG-kiskereskedelemben.',
    temakor_kapcsolat: 'A doktori téma közvetlen szakirodalmi háttere.', kizarasok_tema: 'energiaigény-előrejelzés', darab: '1',
    jeloltek: '[S1] Cím: Machine learning for grocery demand forecasting\nSzerzők: Kovács A.; Smith J. | Folyóirat: Int. J. of Forecasting | Év: 2024 | Típus: article | Hivatkozások: 12 | Szabad hozzáférés: igen\nAbsztrakt: We compare gradient boosting and LSTM models on weekly sales of 1,200 SKUs from three Hungarian retail chains. Promotions improve accuracy by 8 percent.'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási szakirodalom-szűrő vagy. Egy gyakorló vezető doktori kutatásához értékeled a tudományos cikkeket, kizárólag az absztraktjuk alapján: mennyire használhatók a kutatásában, és mi áll bennük. Magyarul írsz. Csak a megadott adatokból dolgozol, nem keresel a weben, és nem találsz ki semmit, ami az absztraktban nem szerepel.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'user',
      req: ['temakor_nev', 'jeloltek'],
      help: 'A témakör adatai a témakörtervből, a cikkek az OpenAlex-találatok közül kerülnek ide (cím, szerzők, folyóirat, év, típus, hivatkozásszám, absztrakt).',
      text: [
        'Feladat: értékeld a következő {{darab}} tudományos cikket a(z) {{temakor_nev}} témakör szempontjából.',
        'Körülírás: {{temakor_leiras}}',
        'Miért fontos a hallgatónak: {{temakor_kapcsolat}}',
        '',
        'Cikkek:',
        '{{jeloltek}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Relevancia: 5 = közvetlenül a doktori témához és a témakörhöz szól, és kutatásként is hasznosítható; 3 = kapcsolódik, de általánosabb, más iparágra vagy más módszerre vonatkozik; 1 = nem ehhez a témához tartozik.',
        'Kizárólag az absztraktból és a megadott adatokból dolgozol. Ha egy cikkhez nincs absztrakt (a jelölés: NINCS ABSZTRAKT), a címből adj óvatos relevanciát (legfeljebb 3), az indokban írd le, hogy absztrakt nélkül értékelsz, és a strukturált mezőket hagyd üresen.',
        'Ne találj ki és ne következtess semmit: ha az absztrakt egy mezőre nem ad választ, hagyd üresen a mezőt, és a nem_derul_ki listában nevezd meg. Üres mező jobb, mint feltételezett tartalom.',
        'Az összefoglaló 2-3 mondat, a "miért fontos" 1-2 mondat a hallgató doktori témája szempontjából; ha 1-2 a relevancia, a "miért fontos" legyen üres.',
        'A cim_hu a cím természetes, pontos magyar fordítása; ha a cím magyar, legyen üres.',
        'Minden megadott azonosítóra adj értékelést, az azonosítókat változtatás nélkül másold.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'mezok', label: '5. A strukturált mezők', role: 'system',
      text: [
        'kutatasi_cel: mit akar a cikk elérni vagy megvizsgálni (1 mondat).',
        'kutatasi_kerdesek: a cikk kutatási kérdései vagy hipotézisei, ahogy az absztrakt megfogalmazza őket (legfeljebb 4 rövid tétel). Ha az absztrakt csak a célt mondja ki, de kérdést vagy hipotézist nem, hagyd üresen.',
        'minta: ki vagy mi volt a vizsgálat tárgya, és mekkora (cégek, termékek, válaszadók, időszak, megfigyelésszám), csak ha az absztrakt megadja.',
        'foldrajzi_scope: melyik ország, régió vagy piac adatairól szól, csak ha az absztrakt megadja.',
        'adat_modszertan: milyen adatforrást és milyen módszert, modellt vagy eljárást használ (1-2 mondat).',
        'fobb_megallapitasok: az absztrakt főbb eredményei, számokkal együtt, ha vannak (1-3 mondat).'
      ].join('\n') },
    { id: 'kizarasok', label: '6. Kizárások', role: 'system',
      text: [
        'Amit a hallgató nem érdekel: {{nem_erdekli}}. Az ilyen témájú cikket 1-es relevanciával értékeld.',
        'A témakör saját kizárásai: {{kizarasok_tema}}.'
      ].join('\n') },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az értékelés elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"ertekelesek":[{"id":string,"cim_hu":string (magyar fordítás, magyar címnél üres),"relevancia":1|2|3|4|5,"indok":string (1 mondat),"osszefoglalo":string,"miert_fontos":string,' +
        '"kutatasi_cel":string,"kutatasi_kerdesek":[string],"minta":string,"foldrajzi_scope":string,"adat_modszertan":string,"fobb_megallapitasok":string,' +
        '"nem_derul_ki":[a mezők nevei közül azok, amelyekre az absztrakt nem ad választ: "kutatasi_cel"|"kutatasi_kerdesek"|"minta"|"foldrajzi_scope"|"adat_modszertan"|"fobb_megallapitasok"]}],"megjegyzes":string (1 mondat, elhagyható)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('sci_rank');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.sciMeta = function (t, a) { return sciMeta_(t, a); };
ACTIONS.sciList = function (t, a) { return sciList_(t, a); };
ACTIONS.sciSearch = function (t, a) { return sciSearch_(t, a); };
ACTIONS.sciSet = function (t, a) { return sciSet_(t, a); };
ACTIONS.sciPreview = function (t, a) { return sciPreview_(t, a); };
ACTIONS.sciRank = function (t, a) { return sciRank_(t, a); };

/* =========================================================================
 * Beállítások és kimenet
 * ========================================================================= */

/** Az admin OpenAlex-kulcsa (Script property). A keresés nem kerül pénzbe, ezért ezzel a hallgatók keresését is a szerver futtatja; a kulcs a böngészőbe nem jut el. */
function sciServerKey_() { return PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || ''; }

function sciServerFetch_(reqs) {
  try {
    return UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + maskKeys_(String((e && e.message) || e)).slice(0, 300));
  }
}

function sciInt_(v, lo, hi, dflt) {
  var n = Math.round(Number(v));
  if (!isFinite(n)) n = dflt;
  return Math.max(lo, Math.min(hi, n));
}

/** A keresés szűrőinek ellenőrzése és alapértékei. */
function sciOpts_(a) {
  a = a || {};
  var types = (Array.isArray(a.types) ? a.types : SCI_TYPES_DEFAULT).map(String).filter(function (t, i, all) {
    return SCI_TYPES.some(function (x) { return x.id === t; }) && all.indexOf(t) === i;
  });
  var lang = String(a.lang || '').toLowerCase();
  if (!/^[a-z]{2}$/.test(lang)) lang = '';
  var years = sciInt_(a.years, 1, SCI_YEARS_MAX, SCI_YEARS_MAX);
  var today = todayStr_();
  return {
    years: years, from: shiftDate_(today, -365 * years), to: today,
    per: sciInt_(a.per_topic, SCI_PER_MIN, SCI_PER_MAX, SCI_PER_DEFAULT),
    types: types, oa: a.oa === true || a.oa === 'true', minCited: sciInt_(a.min_cited, 0, 100000, 0), lang: lang,
    abstract: a.has_abstract === true || a.has_abstract === 'true'
  };
}

function sciFilter_(o) {
  var f = ['from_publication_date:' + o.from, 'to_publication_date:' + o.to];
  if (o.types.length) f.push('type:' + o.types.join('|'));
  if (o.oa) f.push('is_oa:true');
  if (o.minCited > 0) f.push('cited_by_count:>' + (o.minCited - 1));
  if (o.lang) f.push('language:' + o.lang);
  if (o.abstract) f.push('has_abstract:true');
  return f.join(',');
}

/** Keresőkifejezések: a kérésből (szerkesztett), ennek hiányában a témakör OpenAlex-kifejezéseiből. */
function sciTerms_(given, topic) {
  var src = Array.isArray(given) ? given : (topic.openalex || []);
  var out = [];
  src.forEach(function (t) {
    t = String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (t.length >= 3 && out.indexOf(t) < 0) out.push(t);
  });
  return out.slice(0, SCI_TERMS_MAX);
}

function sciOut_(r) {
  var ai = safeJson_(r.ai_json, null);
  var ab = String(r.abstract || '');
  return { sci_id: String(r.sci_id), topic_id: String(r.topic_id), topic_name: String(r.topic_name || ''), oa_id: String(r.oa_id || ''), doi: String(r.doi || ''),
    title: String(r.title || ''), authors: String(r.authors || ''), venue: String(r.venue || ''), year: Number(r.year) || 0, pub_date: String(r.pub_date || ''),
    type: String(r.type || ''), cited: Number(r.cited) || 0, is_oa: String(r.is_oa) === 'igen' || r.is_oa === true, oa_url: String(r.oa_url || ''), lang: String(r.lang || ''),
    has_abstract: !!ab, abstract: ab.length > 700 ? ab.slice(0, 700).replace(/\s+\S*$/, '') + '...' : ab,
    terms: safeJson_(r.terms, []), rank: Number(r.rank) || 0, status: String(r.status || 'aktiv'), found_at: String(r.found_at || ''),
    ai_rel: r.ai_rel === '' || r.ai_rel == null ? 0 : Number(r.ai_rel) || 0, ai: ai && typeof ai === 'object' ? ai : null,
    ai_model: String(r.ai_model || ''), link: String(r.doi || '') ? 'https://doi.org/' + String(r.doi) : (String(r.oa_url || '') || 'https://openalex.org/' + String(r.oa_id || '')) };
}

function sciMeta_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  var out = { user: s.u, owner: o.who, readonly: o.who !== s.u, models: MODELS, defaultModel: cfgVal_(ss, 'MODEL_SCI', 'claude-haiku-5-5'),
    perMin: SCI_PER_MIN, perMax: SCI_PER_MAX, perDefault: SCI_PER_DEFAULT, yearsMax: SCI_YEARS_MAX, types: SCI_TYPES, typesDefault: SCI_TYPES_DEFAULT, langs: SCI_LANGS,
    rankBatch: SCI_RANK_BATCH, serverKey: !!sciServerKey_(), tpl: null };
  if (o.row) {
    var plan = safeJson_(o.row.plan_json, null);
    out.tpl = { tpl_id: String(o.row.tpl_id), name: String(o.row.name || ''), has_plan: !!(plan && plan.temakorok && plan.temakorok.length),
      topics: ((plan && plan.temakorok) || []).map(function (t) { return { id: t.id, nev: t.nev, ki: !!t.ki, openalex: sciTerms_(null, t) }; }) };
  }
  return out;
}

function sciList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, tpl_id: '', items: [], runs: [], total: 0 };
  var id = String(o.row.tpl_id);
  var items = readTable_(ss, 'sci').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; }).map(sciOut_);
  var runs = readTable_(ss, 'sciruns').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.started_at) < String(y.started_at) ? 1 : -1; }).slice(0, 30).map(function (r) {
      return { run_id: String(r.run_id), started_at: String(r.started_at), topic_id: String(r.topic_id), topic_name: String(r.topic_name || ''), terms: safeJson_(r.terms_json, []),
        filters: safeJson_(r.filters_json, {}), per_topic: Number(r.per_topic) || 0, fetched: Number(r.fetched) || 0, added: Number(r.added) || 0, dup: Number(r.dup) || 0,
        errors: Number(r.errors) || 0, ms: Number(r.ms) || 0, note: String(r.note || '') };
    });
  return { owner: o.who, readonly: o.who !== s.u, tpl_id: id, items: items.slice(0, 1500), total: items.length, runs: runs };
}

/** args: {sci_id, status: 'aktiv'|'elvetett'} */
function sciSet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var st = a.status === 'elvetett' ? 'elvetett' : 'aktiv';
  var sh = ss.getSheetByName('sci'), values = sh.getDataRange().getValues(), head = SCHEMA.sci;
  var ci = head.indexOf('sci_id'), co = head.indexOf('owner'), cs = head.indexOf('status');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]) !== String(a.sci_id)) continue;
    if (String(values[i][co]) !== s.u) throw new Error('A cikk nem található.');
    sh.getRange(i + 1, cs + 1).setValue(st);
    return { sci_id: String(a.sci_id), status: st };
  }
  throw new Error('A cikk nem található.');
}

/* =========================================================================
 * Keresés az OpenAlexben
 * ========================================================================= */

function sciDoi_(d) { return String(d || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim().toLowerCase(); }

function sciWork_(w, max) {
  var id = String(w.id || '').replace('https://openalex.org/', '');
  var title = String(w.display_name || w.title || '').replace(/\s+/g, ' ').trim();
  if (!id || !title) return null;
  var pl = w.primary_location || {}, oa = w.open_access || {}, best = w.best_oa_location || {};
  var auth = (w.authorships || []).map(function (x) { return x && x.author && x.author.display_name; }).filter(String);
  var date = String(w.publication_date || '').slice(0, 10);
  return { id: id, doi: sciDoi_(w.doi), title: title.slice(0, 500), authors: auth.slice(0, 6).join('; ') + (auth.length > 6 ? ' et al.' : ''),
    venue: String((pl.source && pl.source.display_name) || '').slice(0, 200), year: Number(w.publication_year) || Number(date.slice(0, 4)) || 0, date: date,
    type: String(w.type || ''), cited: Number(w.cited_by_count) || 0, is_oa: !!oa.is_oa, oa_url: String(oa.oa_url || best.landing_page_url || best.pdf_url || '').slice(0, 500),
    lang: String(w.language || ''), abstract: invertedAbstract_(w.abstract_inverted_index).slice(0, max) };
}

/**
 * args: {tpl_id, topic_id, terms:[...], per_topic, years, types:[...], oa, min_cited, lang, has_abstract}
 * Egy témakör egy hívásban: a kifejezésekre párhuzamosan kérdez, a találatokat kifejezésenként váltogatva (rangsor szerint) fésüli össze,
 * és a témakör még nem ismert cikkeit menti. Nem admin munkamenetben a lekérdezést a böngésző futtatja ({__need}).
 */
function sciSearch_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, a, false);
  var o = sciOpts_(a);
  var terms = sciTerms_(a.terms, c.topic);
  if (!terms.length) throw new Error('Adj meg legalább egy keresőkifejezést a(z) "' + c.topic.nev + '" témakörhöz.');
  var t0 = Date.now(), max = Number(cfgVal_(ss, 'SCI_ABSTRACT_MAX', 1800)) || 1800, oaKey = sciServerKey_();
  var filter = sciFilter_(o);
  var sel = 'id,doi,display_name,publication_year,publication_date,type,cited_by_count,open_access,best_oa_location,primary_location,authorships,language,abstract_inverted_index';
  var perPage = Math.min(100, Math.ceil(o.per * 1.4));
  // Az Apps Script a kódolatlan | és : karaktereket tartalmazó URL-t elutasítja, ezért minden paraméter kódolva megy.
  var reqs = terms.map(function (q) {
    return { url: 'https://api.openalex.org/works?search=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(filter) +
      '&sort=' + encodeURIComponent('relevance_score:desc') + '&per_page=' + perPage + '&select=' + encodeURIComponent(sel) + (oaKey ? '&api_key=' + encodeURIComponent(oaKey) : ''),
      muteHttpExceptions: true };
  });
  // Van szerverkulcs: a szerver kérdez (hallgatónak is). Nincs: admin esetén szerver kulcs nélkül, hallgatónál a böngésző (delegált lépés).
  var resps = oaKey ? sciServerFetch_(reqs) : oaFetchAll_(reqs);
  var errors = [], detail = [], lists = [], fetched = 0, limited = false;
  resps.forEach(function (r, i) {
    var code = r.getResponseCode();
    if (code !== 200) {
      if (code === 429) limited = true;
      var why = code === 0 ? 'a böngésző nem érte el az OpenAlexet' : (code === 429 ? 'túl sok lekérdezés vagy elfogyott a napi keret (429)' : 'HTTP ' + code);
      errors.push(terms[i] + ': ' + why); detail.push({ term: terms[i], n: 0, err: why }); lists.push([]); return;
    }
    var body = safeJson_(r.getContentText(), {});
    var list = (body.results || []).map(function (w) { return sciWork_(w, max); }).filter(function (x) { return x; });
    fetched += list.length; detail.push({ term: terms[i], n: list.length, err: '' }); lists.push(list);
  });
  if (errors.length === resps.length) {
    throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + (limited ? 'Az OpenAlex napi kerete kimerülhetett' + (oaKey ? '. ' : '; saját ingyenes OpenAlex-kulccsal (Kulcsaim oldal) a keret tízszeres. ') : '') + (oaKey ? 'Ellenőrizd az OpenAlex API-kulcsot (Admin fül).' : oaKeyHint_()));
  }
  // Összefésülés: kifejezésenként váltogatva, a rangsor sorrendjében, legfeljebb a kért darabszámig.
  var merged = [], seen = {}, doiSeen = {}, hits = {}, pos = 0, more = true;
  while (more && merged.length < o.per) {
    more = false;
    for (var k = 0; k < lists.length && merged.length < o.per; k++) {
      if (pos >= lists[k].length) continue;
      more = true;
      var w = lists[k][pos];
      (hits[w.id] = hits[w.id] || []);
      if (hits[w.id].indexOf(terms[k]) < 0) hits[w.id].push(terms[k]);
      if (seen[w.id] || (w.doi && doiSeen[w.doi])) continue;
      seen[w.id] = true; if (w.doi) doiSeen[w.doi] = true;
      merged.push(w);
    }
    pos++;
  }
  // A kifejezések találatai a rangsor végén is számítanak (egy cikk több kifejezésre is előjöhet).
  lists.forEach(function (list, k) { list.forEach(function (w) { if (seen[w.id] && hits[w.id] && hits[w.id].indexOf(terms[k]) < 0) hits[w.id].push(terms[k]); }); });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var rows = [], dup = 0, runId = 'SR' + Date.now() + Math.floor(Math.random() * 100), at = nowStr_();
  try {
    var known = {}, knownDoi = {};
    readTable_(ss, 'sci').forEach(function (x) {
      if (String(x.owner) !== s.u || String(x.tpl_id) !== c.tpl_id || String(x.topic_id) !== String(c.topic.id)) return;
      known[String(x.oa_id)] = true; if (x.doi) knownDoi[String(x.doi)] = true;
    });
    merged.forEach(function (w, i) {
      if (known[w.id] || (w.doi && knownDoi[w.doi])) { dup++; return; }
      rows.push({ sci_id: 'S' + Date.now() + Math.floor(Math.random() * 1000) + i, tpl_id: c.tpl_id, owner: s.u, topic_id: c.topic.id, topic_name: c.topic.nev,
        oa_id: w.id, doi: w.doi, title: w.title, authors: w.authors, venue: w.venue, year: w.year, pub_date: w.date, type: w.type, cited: w.cited,
        is_oa: w.is_oa ? 'igen' : 'nem', oa_url: w.oa_url, lang: w.lang, abstract: w.abstract, terms: JSON.stringify(hits[w.id] || []), rank: i + 1,
        status: 'aktiv', run_id: runId, found_at: at, ai_rel: '', ai_json: '', ai_model: '', ai_at: '' });
    });
    appendRows_(ss, 'sci', rows);
    appendRow_(ss, 'sciruns', { run_id: runId, tpl_id: c.tpl_id, owner: s.u, started_at: at, topic_id: c.topic.id, topic_name: c.topic.nev,
      terms_json: JSON.stringify(terms), filters_json: JSON.stringify({ years: o.years, from: o.from, types: o.types, oa: o.oa, min_cited: o.minCited, lang: o.lang, has_abstract: o.abstract }),
      per_topic: o.per, fetched: fetched, added: rows.length, dup: dup, errors: errors.length, ms: Date.now() - t0,
      note: errors.length ? errors.join('; ').slice(0, 500) : '' });
  } finally { lock.releaseLock(); }
  return { run_id: runId, topic_id: c.topic.id, topic_name: c.topic.nev, terms: terms, detail: detail, fetched: fetched, merged: merged.length, added: rows.length, dup: dup,
    errors: errors, items: rows.map(sciOut_), ms: Date.now() - t0 };
}

/* =========================================================================
 * AI-válogatás (az absztraktból, a hallgató saját kulcsával)
 * ========================================================================= */

function sciCandidates_(ss, owner, tplId, topicId, limit, ids) {
  var want = null;
  if (Array.isArray(ids) && ids.length) { want = {}; ids.forEach(function (i) { want[String(i)] = true; }); }
  var rows = readTable_(ss, 'sci').filter(function (r) {
    if (String(r.owner) !== owner || String(r.tpl_id) !== tplId || String(r.topic_id) !== topicId) return false;
    if (want) return !!want[String(r.sci_id)];
    return String(r.status) !== 'elvetett' && (r.ai_rel === '' || r.ai_rel == null);
  });
  rows.sort(function (x, y) { return (Number(x.rank) || 999) - (Number(y.rank) || 999) || (Number(y.cited) || 0) - (Number(x.cited) || 0); });
  return { all: rows.length, take: rows.slice(0, limit) };
}

function sciVars_(f, topic, cands) {
  var vars = tplPromptVars_(f);
  vars.temakor_nev = topic.nev;
  vars.temakor_leiras = topic.leiras || 'nincs megadva';
  vars.temakor_kapcsolat = topic.kapcsolat_a_temahoz || 'nincs megadva';
  vars.kizarasok_tema = (topic.kizarasok || []).join('; ') || 'nincs megadva';
  vars.darab = String(cands.length);
  vars.jeloltek = cands.map(function (r) {
    return '[' + String(r.sci_id) + '] Cím: ' + String(r.title).replace(/\s+/g, ' ') + '\n' +
      'Szerzők: ' + (String(r.authors) || 'nincs megadva') + ' | Folyóirat: ' + (String(r.venue) || 'nincs megadva') + ' | Év: ' + (Number(r.year) || 'nincs megadva') +
      ' | Típus: ' + (String(r.type) || 'nincs megadva') + ' | Hivatkozások: ' + (Number(r.cited) || 0) + ' | Szabad hozzáférés: ' + (String(r.is_oa) === 'igen' ? 'igen' : 'nem') + '\n' +
      'Absztrakt: ' + (String(r.abstract || '').trim() || 'NINCS ABSZTRAKT');
  }).join('\n\n');
  return vars;
}

function sciRankLimit_(v) {
  var n = Math.round(Number(v));
  return Math.max(1, Math.min(SCI_RANK_BATCH, isFinite(n) && n > 0 ? n : SCI_RANK_BATCH));
}

/** args: {tpl_id, topic_id, limit, ids}: kitöltött előnézet, modellhívás nélkül. */
function sciPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, a, true);
  var cd = sciCandidates_(ss, c.owner, c.tpl_id, c.topic.id, sciRankLimit_(a.limit), a.ids);
  var vars = sciVars_(c.f, c.topic, cd.take);
  if (!cd.take.length) vars.jeloltek = '(jelenleg nincs értékelésre váró cikk ebben a témakörben)';
  var pr = renderPrompt_(ss, 'sci_rank', vars);
  var def = PROMPTS.sci_rank, cur = getPrompt_(ss, 'sci_rank');
  var parts = def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; });
  return { key: 'sci_rank', name: def.name, version: pr.version, system: pr.system, user: pr.user, parts: parts, learned_on: cur.learned_on,
    candidates: cd.take.length, waiting: cd.all, batch: SCI_RANK_BATCH, topic: { id: c.topic.id, nev: c.topic.nev } };
}

function sciText_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }

/** Egy értékelés tisztítása. Absztrakt nélküli cikknél a strukturált mezők kötelezően üresek (a modell nem találhat ki semmit). */
function sciClean_(e, hasAbstract) {
  var ai = { cim_hu: sciText_(e.cim_hu, 300), indok: sciText_(e.indok, 400), osszefoglalo: sciText_(e.osszefoglalo, 700), miert_fontos: sciText_(e.miert_fontos, 500),
    kutatasi_cel: sciText_(e.kutatasi_cel, 400), kutatasi_kerdesek: (Array.isArray(e.kutatasi_kerdesek) ? e.kutatasi_kerdesek : (e.kutatasi_kerdesek ? [e.kutatasi_kerdesek] : []))
      .map(function (x) { return sciText_(x, 300); }).filter(String).slice(0, 4),
    minta: sciText_(e.minta, 300), foldrajzi_scope: sciText_(e.foldrajzi_scope, 200), adat_modszertan: sciText_(e.adat_modszertan, 500), fobb_megallapitasok: sciText_(e.fobb_megallapitasok, 700) };
  var rel = Math.max(1, Math.min(5, Math.round(Number(e.relevancia) || 2)));
  if (!hasAbstract) {
    SCI_FIELDS.forEach(function (k) { ai[k] = k === 'kutatasi_kerdesek' ? [] : ''; });
    ai.osszefoglalo = ''; ai.miert_fontos = ''; rel = Math.min(rel, 3);
  }
  var missing = [];
  SCI_FIELDS.forEach(function (k) {
    var empty = k === 'kutatasi_kerdesek' ? !ai[k].length : !ai[k];
    if (empty) missing.push(k);
  });
  ai.nem_derul_ki = missing;
  ai.absztrakt_nelkul = !hasAbstract;
  return { rel: rel, ai: ai };
}

/** args: {tpl_id, topic_id, limit (legfeljebb 8), ids, model}: a témakör még nem értékelt (vagy a megadott) cikkeinek AI-válogatása az absztraktból. */
function sciRank_(token, args) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var c = newsContext_(ss, s, args, false);
  var cd = sciCandidates_(ss, s.u, c.tpl_id, c.topic.id, sciRankLimit_(args.limit), args.ids);
  if (!cd.take.length) return { topic_id: c.topic.id, ranked: 0, requested: 0, remaining: 0, items: [], cost_usd: 0, ms: 0 };
  var cfg = config_(ss);
  var vars = sciVars_(c.f, c.topic, cd.take);
  var pr = renderPrompt_(ss, 'sci_rank', vars);
  var model = pickModel_(args.model, cfg.MODEL_SCI || 'claude-haiku-5-5', s);
  var payload = { model: model, max_tokens: 12000, system: pr.system, messages: [{ role: 'user', content: pr.user }] };
  var res = callClaudeRaw_(ss, s.u, 'sci:' + c.topic.id, payload);
  var parsed = parseJsonLoose_(res.text);
  var list = (parsed && Array.isArray(parsed.ertekelesek)) ? parsed.ertekelesek : [];
  var byId = {};
  cd.take.forEach(function (r) { byId[String(r.sci_id)] = r; });
  var upd = {};
  list.forEach(function (e) {
    var id = String((e && e.id) || '').replace(/^\[|\]$/g, '');
    if (!byId[id] || upd[id]) return;
    upd[id] = sciClean_(e, !!String(byId[id].abstract || '').trim());
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var changed = [];
  try {
    var sh = ss.getSheetByName('sci'), values = sh.getDataRange().getValues(), head = SCHEMA.sci;
    var ci = head.indexOf('sci_id'), cr = head.indexOf('ai_rel'), at = nowStr_();
    for (var i = 1; i < values.length; i++) {
      var u = upd[String(values[i][ci])];
      if (!u || String(values[i][head.indexOf('owner')]) !== s.u) continue;
      sh.getRange(i + 1, cr + 1, 1, 4).setValues([[u.rel, JSON.stringify(u.ai), model, at]]);
      var o = sciOut_(readRowObj_(head, values[i]));
      o.ai_rel = u.rel; o.ai = u.ai; o.ai_model = model;
      changed.push(o);
    }
  } finally { lock.releaseLock(); }
  var waiting = args.ids && args.ids.length ? 0 : cd.all - changed.length;
  return { topic_id: c.topic.id, topic_name: c.topic.nev, ranked: changed.length, requested: cd.take.length, remaining: Math.max(0, waiting), items: changed,
    comment: parsed ? sciText_(parsed.megjegyzes, 300) : '', cost_usd: res.cost, ms: res.ms, model: model, prompt_ver: pr.version, raw: parsed ? '' : String(res.text || '').slice(0, 1200) };
}
