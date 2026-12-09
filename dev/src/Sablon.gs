/**
 * Eseményradar 2.0: kiinduló sablonok és témakörterv (külön fájl: Sablon.gs, a Kód, Kutatoi, Jovokep után)
 *
 * A hallgató egy vagy több sablont tölt ki (terület, szerep, doktori téma, kulcsfogalmak, érdeklődés, kizárások,
 * földrajz, nyelvek, szereplők, forrástípusok). Egyszerre egy sablon aktív. A sablonból az AI 5-8 témakört javasol
 * (tpl_plan), a hallgató ezt szerkeszti, egészében vagy témakörönként (tpl_topic) újragenerálja, indoklással.
 * Később ez a terv irányítja a hírek és a tudományos források gyűjtését.
 *
 * A fájl a Kód.gs globális objektumait bővíti (ACTIONS, SCHEMA, PROMPTS, config-kulcsok). A modellhívás a közös
 * callClaudeRaw_ függvényen megy, így az 1.5 saját kulcsos (delegált) módjában is működik: a műveletek a külső hívás
 * előtt nem írnak az adatbázisba.
 *
 * Minden új prompt egységes, hét részből álló vázra épül:
 *   1. Szerep  2. Kutatói kontextus (a sablonból)  3. Feladat  4. Minőségi szabályok  5. Kizárások
 *   6. Újragenerálási kérés (csak ha van)  7. Kimeneti formátum (zárolt)
 */

APP_VERSION = '2.0-dev';

SCHEMA.templates = ['tpl_id', 'owner', 'name', 'active', 'fields_json', 'plan_json', 'history_json', 'created_at', 'updated_at'];

CONFIG_V13.push(
  { key: 'MODEL_TEMPLATE', value: 'claude-sonnet-5-5', note: 'Sablon: a témakörterv alapértelmezett modellje' },
  { key: 'TPL_MAX', value: 10, note: 'Sablon: egy felhasználónak legfeljebb ennyi sablonja lehet' }
);

var TPL_SOURCE_TYPES = [
  { id: 'hirek', name: 'Hírek és sajtó' },
  { id: 'szakmai', name: 'Szakmai elemzések és szaksajtó' },
  { id: 'hatosagi', name: 'Hatósági és jogszabályi anyagok' },
  { id: 'statisztika', name: 'Statisztikák és adatközlések' },
  { id: 'ceges', name: 'Vállalati közlemények és jelentések' },
  { id: 'kutatasi', name: 'Kutatóintézeti és tanácsadói jelentések' }
];
var TPL_LANGS = [{ id: 'hu', name: 'magyar' }, { id: 'en', name: 'angol' }, { id: 'de', name: 'német' }];
var TPL_SRC_DEFAULT = 10, TPL_SRC_MAX = 20;
var TPL_TOPICS_MIN = 3, TPL_TOPICS_MAX = 8;

/** A sablonmezők leírása: a felület és az ellenőrzés is ebből dolgozik. */
var TPL_FIELDS = [
  { id: 'nev', label: 'A sablon neve', max: 80, req: true, help: 'Csak neked szól, például: Doktori téma, Munkahelyi figyelés.' },
  { id: 'terulet', label: 'Terület vagy ágazat', max: 200, req: true, help: 'Például: élelmiszer-kiskereskedelem, gyógyszer-nagykereskedelem, logisztikai szolgáltatás.' },
  { id: 'szerep', label: 'Saját szerep', max: 150, help: 'Például: kereskedelmi igazgató egy nemzetközi diszkontláncnál.' },
  { id: 'tema', label: 'A doktori téma munkacíme', max: 300, req: true },
  { id: 'kulcsfogalmak', label: 'Kulcsfogalmak (3-8)', list: true, maxItems: 8, max: 80, req: true, help: 'Soronként egy, vagy vesszővel elválasztva.' },
  { id: 'erdekli', label: 'Ami kifejezetten érdekel', max: 800, area: true },
  { id: 'nem_erdekli', label: 'Ami nem érdekel (kizárások)', max: 600, area: true },
  { id: 'foldrajz', label: 'Földrajzi kör', max: 200, help: 'Például: Magyarország és az Európai Unió, kiemelten Németország.' },
  { id: 'nyelvek', label: 'A források nyelve', multi: TPL_LANGS },
  { id: 'szereplok', label: 'Figyelendő szereplők', max: 600, area: true, help: 'Cégek, hatóságok, szövetségek, kutatóhelyek.' },
  { id: 'forrastipusok', label: 'Forrástípusok', multi: TPL_SOURCE_TYPES },
  { id: 'forrasszam', label: 'Források száma témakörönként', num: true, min: 1, max: TPL_SRC_MAX, dflt: TPL_SRC_DEFAULT }
];

/* =========================================================================
 * Promptok
 * ========================================================================= */

var TPL_VARS = {
  terulet: 'a sablon Terület vagy ágazat mezője',
  szerep: 'a sablon Saját szerep mezője',
  tema: 'a doktori téma munkacíme',
  kulcsfogalmak: 'a kulcsfogalmak, pontosvesszővel',
  erdekli: 'ami a hallgatót kifejezetten érdekli',
  nem_erdekli: 'ami nem érdekli (kizárások)',
  foldrajz: 'a földrajzi kör',
  nyelvek: 'a források nyelve',
  szereplok: 'a figyelendő szereplők',
  forrastipusok: 'a választott forrástípusok'
};
var TPL_SAMPLE = {
  terulet: 'élelmiszer-kiskereskedelem', szerep: 'kategóriamenedzser egy hazai kereskedelmi hálózatnál',
  tema: 'A saját márkás termékek árazási stratégiái és a fogyasztói árérzékenység infláció idején',
  kulcsfogalmak: 'saját márka; árérzékenység; infláció; promóció; kategóriamenedzsment',
  erdekli: 'árszabályozás hatása, diszkontok terjeszkedése', nem_erdekli: 'nem élelmiszer termékek, e-kereskedelmi logisztika',
  foldrajz: 'Magyarország és az Európai Unió', nyelvek: 'magyar, angol', szereplok: 'GVH, KSH, Lidl, Aldi, Spar, CBA, Coop',
  forrastipusok: 'Hírek és sajtó; Szakmai elemzések és szaksajtó; Statisztikák és adatközlések'
};

function tplVars_(extra) {
  var v = {};
  Object.keys(TPL_VARS).forEach(function (k) { v[k] = TPL_VARS[k]; });
  Object.keys(extra || {}).forEach(function (k) { v[k] = extra[k]; });
  return v;
}
function tplSample_(extra) {
  var v = {};
  Object.keys(TPL_SAMPLE).forEach(function (k) { v[k] = TPL_SAMPLE[k]; });
  Object.keys(extra || {}).forEach(function (k) { v[k] = extra[k]; });
  return v;
}

var TPL_CONTEXT_TEXT = [
  'Kutatói kontextus (a hallgató kiinduló sablonjából):',
  '- Terület vagy ágazat: {{terulet}}',
  '- Saját szerep: {{szerep}}',
  '- Doktori téma (munkacím): {{tema}}',
  '- Kulcsfogalmak: {{kulcsfogalmak}}',
  '- Ami kifejezetten érdekli: {{erdekli}}',
  '- Ami nem érdekli: {{nem_erdekli}}',
  '- Földrajzi kör: {{foldrajz}}',
  '- A források nyelve: {{nyelvek}}',
  '- Figyelendő szereplők: {{szereplok}}',
  '- Forrástípusok: {{forrastipusok}}'
].join('\n');

var TPL_TOPIC_SCHEMA = '{"nev":string (3-8 szó),"leiras":string (2-3 mondat: mi tartozik ide és mi nem),' +
  '"kapcsolat_a_temahoz":string (1-2 mondat: miért fontos a doktori téma és a szakmai munka szempontjából),' +
  '"tempo":"gyors"|"lassu" (gyors: hírek, szabályozás, piaci lépések; lassú: kutatás, trendek, statisztika),' +
  '"kereses_hu":[string] (4-8 magyar keresőkifejezés, 2-5 szó),"kereses_en":[string] (4-8 angol keresőkifejezés, 2-5 szó),' +
  '"openalex":[string] (3-5 angol, tudományos szaknyelvi kifejezés az OpenAlex-kereséshez, 2-5 szó),' +
  '"kizarasok":[string] (0-5 rövid kizárás, amely ebben a témakörben gyakori téves találatot szűr ki)}';

PROMPTS.tpl_plan = {
  name: 'Sablon: témakörterv',
  where: 'Sablonok fül, Témakörterv készítése: a kiinduló sablonból 5-8 figyelendő témakört javasol, keresőkifejezésekkel. A teljes bemenet ebből a promptból áll (a Kutatói kontextus a sablon mezőiből töltődik), külön adat nem megy a modellnek.',
  vars: tplVars_({ elozo_terv: 'újragenerálásnál az előző terv témaköreinek rövid listája', indoklas: 'újragenerálásnál a hallgató kérése' }),
  sample: tplSample_({ elozo_terv: '', indoklas: '' }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatásmódszertani tanácsadó vagy. Gyakorló vezetőket segítesz abban, hogy megtervezzék, milyen híreket, szakmai anyagokat és tudományos forrásokat figyeljenek rendszeresen a doktori kutatásukhoz és a szakmai munkájukhoz. Magyarul írsz.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'system',
      text: [
        'Feladat: javasolj 5-8 témakört, amelyek együtt lefedik, mit érdemes rendszeresen figyelni a hallgató doktori témája és szakmai munkája szempontjából.',
        'Minden témakörhöz adj körülírást, indokold a doktori témához való kapcsolatát, és adj magyar és angol keresőkifejezéseket a hírek és szakmai anyagok kereséséhez, valamint angol szaknyelvi kifejezéseket a tudományos (OpenAlex) kereséshez.',
        'A témakörök sorrendje a doktori téma szempontjából vett fontosságot kövesse.'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'A témakörök ne fedjék egymást: egy tipikus hír vagy cikk egyértelműen egy témakörbe tartozzon.',
        'Legyen köztük gyorsan változó (hírek, szabályozás, piaci lépések) és lassabban változó (kutatás, trendek, statisztika) témakör is.',
        'A keresőkifejezések legyenek konkrétak, 2-5 szavasak, és olyanok, amelyekre egy keresőben valóban releváns találat jön. Használd a megadott kulcsfogalmakat és szereplőket, de ne csak ezeket ismételd.',
        'A magyar és az angol kifejezések ne egymás szó szerinti fordításai legyenek: mindkét nyelven a ténylegesen használt szakszavakat és megfogalmazásokat add meg.',
        'Az OpenAlex-kifejezések a tudományos szakirodalom fogalmait használják (például "private label pricing" és nem "Lidl new prices").',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: [
        'Arra, amit a hallgató a nem érdekli mezőben megadott, ne javasolj témakört, és a keresőkifejezésekben se szerepeljen.',
        'Ne legyen általános, minden ágazatra igaz témakör (például önmagában digitalizáció vagy fenntarthatóság); ha egy ilyen terület fontos, a hallgató területére és témájára szűkítve fogalmazd meg.',
        'Ne javasolj olyan témakört, amelyhez a megadott földrajzi körben és nyelveken várhatóan alig van forrás.',
        'A keresőkifejezésekben ne szerepeljen évszám, konkrét dátum vagy időre utaló szó (például 2025, idei, legújabb), mert a terv hosszabb ideig használatban marad és a gyűjtés időablakát a rendszer külön adja meg. Kivétel, ha a hallgató a sablonban kifejezetten kéri.'
      ].join('\n') },
    { id: 'ujra', label: '6. Újragenerálási kérés', role: 'user', cond: 'elozo_terv',
      help: 'Csak újragenerálásnál kerül a promptba.',
      text: [
        'Ez egy újragenerálás. Az előző terv témakörei: {{elozo_terv}}',
        'A hallgató kérése: {{indoklas}}',
        'Ezt vedd figyelembe. Ami az előző tervben jó volt és nem ütközik a kéréssel, azt tartsd meg.'
      ].join('\n') },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, a terv elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"temakorok":[' + TPL_TOPIC_SCHEMA + '],"megjegyzes":string (2-3 mondat: a terv logikája, és mire figyeljen a hallgató a szerkesztésnél)}'
      ].join('\n') }
  ]
};

PROMPTS.tpl_topic = {
  name: 'Sablon: egy témakör újragenerálása',
  where: 'Sablonok fül, egy témakör Újragenerálás gombja: csak az adott témakört írja újra, a többi témakört is megkapja, hogy ne legyen átfedés. A teljes bemenet ebből a promptból áll.',
  vars: tplVars_({ temakor: 'az újragenerálandó témakör jelenlegi tartalma', tobbi_temakor: 'a terv többi témakörének neve és körülírása', indoklas: 'a hallgató kérése (lehet üres)' }),
  sample: tplSample_({ temakor: 'Árszabályozás: hatósági árak és árrésstop hatása', tobbi_temakor: 'Saját márkás stratégiák; Fogyasztói árérzékenység', indoklas: 'legyen benne az uniós szabályozás is' }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatásmódszertani tanácsadó vagy. Egy gyakorló vezető doktori kutatásához készült forrásfigyelési terv egyik témakörét dolgozod át. Magyarul írsz.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat', role: 'user', req: ['temakor', 'tobbi_temakor'],
      text: [
        'Feladat: írd újra ezt a témakört: {{temakor}}',
        'A terv többi témaköre (ezekkel ne legyen átfedés): {{tobbi_temakor}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'A témakör maradjon a doktori téma szempontjából releváns, és egyértelműen elkülönüljön a többi témakörtől.',
        'A keresőkifejezések legyenek konkrétak, 2-5 szavasak; a magyar és az angol kifejezések ne egymás szó szerinti fordításai legyenek.',
        'Az OpenAlex-kifejezések a tudományos szakirodalom fogalmait használják.',
        'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'kizarasok', label: '5. Kizárások', role: 'system',
      text: 'Arra, amit a hallgató a nem érdekli mezőben megadott, ne térj ki, és a keresőkifejezésekben se szerepeljen. Ne fogalmazz általános, minden ágazatra igaz témakört. A keresőkifejezésekben ne szerepeljen évszám, konkrét dátum vagy időre utaló szó (például 2025, idei, legújabb), mert a terv hosszabb ideig használatban marad és a gyűjtés időablakát a rendszer külön adja meg. Kivétel, ha a hallgató a sablonban kifejezetten kéri.' },
    { id: 'ujra', label: '6. Újragenerálási kérés', role: 'user', cond: 'indoklas',
      help: 'Csak akkor kerül a promptba, ha a hallgató indoklást írt.',
      text: 'A hallgató kérése ehhez a témakörhöz: {{indoklas}}. Ezt vedd figyelembe; ami a jelenlegi változatban jó, azt tartsd meg.' },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja.',
      text: 'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül: {"temakor":' + TPL_TOPIC_SCHEMA + '}' }
  ]
};
PROMPT_KEYS.push('tpl_plan', 'tpl_topic');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.tplMeta = function (t) { return tplMeta_(t); };
ACTIONS.tplList = function (t, a) { return tplList_(t, a); };
ACTIONS.tplSave = function (t, a) { return tplSave_(t, a); };
ACTIONS.tplDelete = function (t, a) { return tplDelete_(t, a); };
ACTIONS.tplActivate = function (t, a) { return tplActivate_(t, a); };
ACTIONS.tplCopy = function (t, a) { return tplCopy_(t, a); };
ACTIONS.tplPlan = function (t, a) { return tplPlan_(t, a); };
ACTIONS.tplTopic = function (t, a) { return tplTopic_(t, a); };
ACTIONS.tplSavePlan = function (t, a) { return tplSavePlan_(t, a); };
ACTIONS.tplPreview = function (t, a) { return tplPreview_(t, a); };

function tplMeta_(token) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  return { fields: TPL_FIELDS, sourceTypes: TPL_SOURCE_TYPES, langs: TPL_LANGS, srcMax: TPL_SRC_MAX, srcDefault: TPL_SRC_DEFAULT,
           topicsMin: TPL_TOPICS_MIN, topicsMax: TPL_TOPICS_MAX, models: MODELS,
           defaultModel: cfgVal_(ss, 'MODEL_TEMPLATE', 'claude-sonnet-5-5'), user: s.u };
}

/** A felhasználó sablonjai (admin: a view paraméterrel más felhasználóé is, csak olvasásra). */
function tplList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var who = tplWho_(s, a);
  return { owner: who, readonly: who !== s.u, items: tplRows_(ss, who).map(tplOut_) };
}

function tplWho_(s, a) {
  var v = String((a && a.view) || '');
  if (s.r === 'admin' && v.indexOf('u:') === 0) return v.slice(2);
  return s.u;
}

function tplRows_(ss, owner) {
  return readTable_(ss, 'templates').filter(function (r) { return String(r.owner) === String(owner); })
    .sort(function (x, y) { return String(x.created_at) < String(y.created_at) ? -1 : 1; });
}

function tplBool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

function tplOut_(r) {
  return { tpl_id: String(r.tpl_id), owner: String(r.owner), name: String(r.name || ''), active: tplBool_(r.active),
           fields: safeJson_(r.fields_json, {}), plan: safeJson_(r.plan_json, null),
           history: safeJson_(r.history_json, []).map(function (h) { return { saved_at: h.saved_at, reason: h.reason, n: (h.plan && h.plan.temakorok || []).length }; }),
           created_at: r.created_at, updated_at: r.updated_at };
}

/** A saját sablon beolvasása írásra. */
function tplOwn_(ss, s, id) {
  var row = readTable_(ss, 'templates').filter(function (r) { return String(r.tpl_id) === String(id); })[0];
  if (!row || String(row.owner) !== s.u) throw new Error('A sablon nem található.');
  return row;
}

/** Egy sablonsor mezőinek frissítése (tpl_id alapján). */
function tplUpdate_(ss, id, obj) {
  var sh = ss.getSheetByName('templates');
  var values = sh.getDataRange().getValues(), head = SCHEMA.templates;
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][head.indexOf('tpl_id')]) !== String(id)) continue;
    Object.keys(obj).forEach(function (k) {
      var c = head.indexOf(k);
      if (c >= 0) sh.getRange(i + 1, c + 1).setValue(obj[k]);
    });
    return true;
  }
  throw new Error('A sablon nem található.');
}

function tplLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/** A sablonmezők ellenőrzése és tisztítása. */
function tplClean_(f) {
  f = f || {};
  var out = {};
  TPL_FIELDS.forEach(function (d) {
    var v = f[d.id];
    if (d.num) {
      var n = Math.round(Number(v));
      out[d.id] = isFinite(n) && n >= d.min ? Math.min(d.max, n) : d.dflt;
      return;
    }
    if (d.multi) {
      var ids = d.multi.map(function (x) { return x.id; });
      out[d.id] = (Array.isArray(v) ? v : []).map(String).filter(function (x, i, all) { return ids.indexOf(x) >= 0 && all.indexOf(x) === i; });
      return;
    }
    if (d.list) {
      var arr = Array.isArray(v) ? v : String(v || '').split(/[\n,;]+/);
      arr = arr.map(function (x) { return String(x).replace(/\s+/g, ' ').trim().slice(0, d.max); }).filter(String)
        .filter(function (x, i, all) { return all.indexOf(x) === i; });
      if (arr.length > d.maxItems) throw new Error('A(z) "' + d.label + '" mezőben legfeljebb ' + d.maxItems + ' elem lehet.');
      if (d.req && arr.length < 3) throw new Error('Adj meg legalább 3 kulcsfogalmat.');
      out[d.id] = arr;
      return;
    }
    var t = String(v == null ? '' : v).replace(/\r/g, '').trim();
    if (t.length > d.max) throw new Error('A(z) "' + d.label + '" mező legfeljebb ' + d.max + ' karakter lehet.');
    if (d.req && !t) throw new Error('A(z) "' + d.label + '" mező kitöltése kötelező.');
    out[d.id] = t;
  });
  if (!out.nyelvek.length) out.nyelvek = ['hu', 'en'];
  return out;
}

/**
 * args: {tpl_id (meglévőnél), fields}
 * Új sablon: ha a felhasználónak még nincs aktív sablonja, ez lesz az aktív.
 */
function tplSave_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var f = tplClean_(a.fields);
  return tplLock_(function () {
    var mine = tplRows_(ss, s.u);
    var id = String(a.tpl_id || '');
    if (id) {
      tplOwn_(ss, s, id);
      tplUpdate_(ss, id, { name: f.nev, fields_json: JSON.stringify(f), updated_at: nowStr_() });
    } else {
      var max = Number(cfgVal_(ss, 'TPL_MAX', 10));
      if (mine.length >= max) throw new Error('Legfeljebb ' + max + ' sablonod lehet. Törölj egyet, mielőtt újat hozol létre.');
      id = 'TPL' + Date.now() + Math.floor(Math.random() * 1000);
      appendRow_(ss, 'templates', { tpl_id: id, owner: s.u, name: f.nev, active: !mine.some(function (r) { return tplBool_(r.active); }),
        fields_json: JSON.stringify(f), plan_json: '', history_json: '[]', created_at: nowStr_(), updated_at: nowStr_() });
    }
    return { saved: id, items: tplRows_(ss, s.u).map(tplOut_) };
  });
}

function tplDelete_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  return tplLock_(function () {
    tplOwn_(ss, s, a.tpl_id);
    var sh = ss.getSheetByName('templates');
    var values = sh.getDataRange().getValues(), head = SCHEMA.templates;
    for (var i = values.length - 1; i >= 1; i--) {
      if (String(values[i][head.indexOf('tpl_id')]) === String(a.tpl_id)) {
        // A sor kiürítése (a readTable_ az üres sorokat kihagyja); így a többi sor indexe nem csúszik el.
        sh.getRange(i + 1, 1, 1, head.length).setValues([head.map(function () { return ''; })]);
      }
    }
    return { items: tplRows_(ss, s.u).map(tplOut_) };
  });
}

function tplActivate_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  return tplLock_(function () {
    tplOwn_(ss, s, a.tpl_id);
    tplRows_(ss, s.u).forEach(function (r) {
      var on = String(r.tpl_id) === String(a.tpl_id);
      if (tplBool_(r.active) !== on) tplUpdate_(ss, r.tpl_id, { active: on });
    });
    return { items: tplRows_(ss, s.u).map(tplOut_) };
  });
}

function tplCopy_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var src = tplOwn_(ss, s, a.tpl_id);
  var f = safeJson_(src.fields_json, {});
  f.nev = String((f.nev || 'Sablon') + ' (másolat)').slice(0, 80);
  return tplLock_(function () {
    var max = Number(cfgVal_(ss, 'TPL_MAX', 10));
    if (tplRows_(ss, s.u).length >= max) throw new Error('Legfeljebb ' + max + ' sablonod lehet.');
    var id = 'TPL' + Date.now() + Math.floor(Math.random() * 1000);
    appendRow_(ss, 'templates', { tpl_id: id, owner: s.u, name: f.nev, active: false, fields_json: JSON.stringify(f),
      plan_json: src.plan_json || '', history_json: '[]', created_at: nowStr_(), updated_at: nowStr_() });
    return { saved: id, items: tplRows_(ss, s.u).map(tplOut_) };
  });
}

/** A sablonmezők a promptváltozókhoz: listák pontosvesszővel, üres mező helyén "nincs megadva". */
function tplPromptVars_(f) {
  var name = function (list, ids) {
    return (ids || []).map(function (id) { var x = list.filter(function (y) { return y.id === id; })[0]; return x ? x.name : id; }).join(', ');
  };
  var v = {
    terulet: f.terulet, szerep: f.szerep, tema: f.tema, kulcsfogalmak: (f.kulcsfogalmak || []).join('; '),
    erdekli: f.erdekli, nem_erdekli: f.nem_erdekli, foldrajz: f.foldrajz,
    nyelvek: name(TPL_LANGS, f.nyelvek), szereplok: f.szereplok, forrastipusok: name(TPL_SOURCE_TYPES, f.forrastipusok)
  };
  Object.keys(v).forEach(function (k) { v[k] = String(v[k] || '').replace(/\s*\n\s*/g, '; ').trim() || 'nincs megadva'; });
  return v;
}

function tplTopicLine_(t) {
  return t.nev + (t.leiras ? ': ' + t.leiras : '');
}

/** A modell által adott témakör ellenőrzése, tisztítása. A meglévő azonosító és forrásszám megmarad. */
function tplCleanTopic_(t, keep) {
  t = t || {};
  var list = function (v, max, len) {
    return (Array.isArray(v) ? v : String(v || '').split(/[\n;]+/)).map(function (x) { return String(x).replace(/\s+/g, ' ').trim().slice(0, len || 80); })
      .filter(String).filter(function (x, i, all) { return all.indexOf(x) === i; }).slice(0, max);
  };
  var out = {
    id: (keep && keep.id) || ('K' + Utilities.getUuid().replace(/-/g, '').slice(0, 6)),
    nev: String(t.nev || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    leiras: String(t.leiras || t.korulirasa || t['leírás'] || '').trim().slice(0, 800),
    kapcsolat_a_temahoz: String(t.kapcsolat_a_temahoz || '').trim().slice(0, 600),
    tempo: t.tempo === 'lassu' ? 'lassu' : 'gyors',
    kereses_hu: list(t.kereses_hu, 10), kereses_en: list(t.kereses_en, 10), openalex: list(t.openalex, 8),
    kizarasok: list(t.kizarasok, 6, 120)
  };
  var n = keep && keep.forrasszam !== undefined ? Math.round(Number(keep.forrasszam)) : (t.forrasszam !== undefined ? Math.round(Number(t.forrasszam)) : NaN);
  if (isFinite(n) && n >= 1) out.forrasszam = Math.min(TPL_SRC_MAX, n);
  if (keep && keep.ki === true) out.ki = true;
  return out;
}

function tplTopicOk_(t) { return !!(t.nev && (t.kereses_hu.length || t.kereses_en.length)); }

/** Az előző terv a történetbe (legfeljebb 5 változat). */
function tplPushHistory_(row, reason) {
  var hist = safeJson_(row.history_json, []);
  var old = safeJson_(row.plan_json, null);
  if (old && old.temakorok && old.temakorok.length) hist.unshift({ saved_at: nowStr_(), reason: reason, plan: old });
  return JSON.stringify(hist.slice(0, 5));
}

/**
 * Teljes témakörterv. args: {tpl_id, model, indoklas}
 * Ha már van terv, az újragenerálás megkapja az előző témaköreit és a hallgató kérését.
 */
function tplPlan_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = tplOwn_(ss, s, a.tpl_id);
  var f = safeJson_(row.fields_json, {});
  var old = safeJson_(row.plan_json, null);
  var cfg = config_(ss);
  var model = pickModel_(a.model, cfg.MODEL_TEMPLATE || 'claude-sonnet-5-5', s);
  var pr = tplRender_(ss, 'tpl_plan', f, old, { indoklas: a.indoklas });
  var res = callClaudeRaw_(ss, s.u, 'sablon:temakorterv', {
    model: model, max_tokens: 9000, system: pr.system, messages: [{ role: 'user', content: pr.user }]
  });
  var c = parseJsonLoose_(res.text);
  if (!c || !Array.isArray(c.temakorok)) throw new Error('A témakörterv nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  var topics = c.temakorok.map(function (t) { return tplCleanTopic_(t); }).filter(tplTopicOk_).slice(0, TPL_TOPICS_MAX);
  if (topics.length < TPL_TOPICS_MIN) throw new Error('A modell túl kevés használható témakört adott (' + topics.length + '). Próbáld újra.');
  var plan = { temakorok: topics, megjegyzes: String(c.megjegyzes || '').slice(0, 1200), generated_at: nowStr_(), model: model,
               prompt_ver: pr.version, cost_usd: res.cost, ms: res.ms, indoklas: String(a.indoklas || '').slice(0, 1000), kezi: false };
  return tplLock_(function () {
    var cur = tplOwn_(ss, s, a.tpl_id);
    tplUpdate_(ss, a.tpl_id, { plan_json: JSON.stringify(plan), history_json: tplPushHistory_(cur, old ? 'újragenerálás' : ''), updated_at: nowStr_() });
    return { tpl: tplOut_(tplOwn_(ss, s, a.tpl_id)), cost_usd: res.cost, ms: res.ms, stop: res.stop };
  });
}

/** Egy témakör újragenerálása. args: {tpl_id, topic_id, model, indoklas} */
function tplTopic_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = tplOwn_(ss, s, a.tpl_id);
  var f = safeJson_(row.fields_json, {});
  var plan = safeJson_(row.plan_json, null);
  if (!plan || !plan.temakorok) throw new Error('Ehhez a sablonhoz még nincs témakörterv.');
  var cur = plan.temakorok.filter(function (t) { return t.id === a.topic_id; })[0];
  if (!cur) throw new Error('A témakör nem található.');
  var cfg = config_(ss);
  var model = pickModel_(a.model, cfg.MODEL_TEMPLATE || 'claude-sonnet-5-5', s);
  var pr = tplRender_(ss, 'tpl_topic', f, plan, { indoklas: a.indoklas, topic: cur });
  var res = callClaudeRaw_(ss, s.u, 'sablon:temakor', {
    model: model, max_tokens: 4000, system: pr.system, messages: [{ role: 'user', content: pr.user }]
  });
  var c = parseJsonLoose_(res.text);
  var t = c && (c.temakor || (c.nev ? c : null));
  if (!t) throw new Error('A témakör nem a várt szerkezetben érkezett. Próbáld újra.');
  var nt = tplCleanTopic_(t, cur);
  if (!tplTopicOk_(nt)) throw new Error('A modell hiányos témakört adott. Próbáld újra.');
  return tplLock_(function () {
    var row2 = tplOwn_(ss, s, a.tpl_id);
    var p2 = safeJson_(row2.plan_json, null);
    var hist = tplPushHistory_(row2, 'témakör újragenerálása: ' + cur.nev);
    p2.temakorok = p2.temakorok.map(function (x) { return x.id === cur.id ? nt : x; });
    p2.kezi = true;
    tplUpdate_(ss, a.tpl_id, { plan_json: JSON.stringify(p2), history_json: hist, updated_at: nowStr_() });
    return { tpl: tplOut_(tplOwn_(ss, s, a.tpl_id)), topic: nt, cost_usd: res.cost, ms: res.ms };
  });
}

/** Kézi szerkesztés mentése. args: {tpl_id, plan: {temakorok: [...]}} */
function tplSavePlan_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var inp = a.plan || {};
  var row = tplOwn_(ss, s, a.tpl_id);
  var old = safeJson_(row.plan_json, null) || {};
  var oldById = {};
  (old.temakorok || []).forEach(function (t) { oldById[t.id] = t; });
  var topics = (Array.isArray(inp.temakorok) ? inp.temakorok : []).map(function (t) {
    t = t || {};
    var keep = { id: oldById[t.id] ? t.id : '', forrasszam: t.forrasszam === '' || t.forrasszam == null ? undefined : t.forrasszam, ki: t.ki === true };
    var nt = tplCleanTopic_(t, keep);
    if (!nt.nev) throw new Error('Minden témakörnek legyen neve.');
    if (!nt.kereses_hu.length && !nt.kereses_en.length) throw new Error('A(z) "' + nt.nev + '" témakörhöz adj meg legalább egy keresőkifejezést.');
    return nt;
  });
  if (topics.length < 1) throw new Error('Legalább egy témakör kell.');
  if (topics.length > TPL_TOPICS_MAX + 4) throw new Error('Legfeljebb ' + (TPL_TOPICS_MAX + 4) + ' témakör lehet.');
  var plan = {};
  Object.keys(old).forEach(function (k) { plan[k] = old[k]; });
  plan.temakorok = topics;
  plan.kezi = true;
  plan.edited_at = nowStr_();
  return tplLock_(function () {
    var cur = tplOwn_(ss, s, a.tpl_id);
    tplUpdate_(ss, a.tpl_id, { plan_json: JSON.stringify(plan), history_json: tplPushHistory_(cur, 'kézi szerkesztés'), updated_at: nowStr_() });
    return { tpl: tplOut_(tplOwn_(ss, s, a.tpl_id)) };
  });
}

/** A prompt összeállítása egy sablonra (a futtatás és az előnézet ugyanezt használja). */
function tplRender_(ss, key, f, plan, o) {
  o = o || {};
  var vars = tplPromptVars_(f);
  var reason = String(o.indoklas || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (key === 'tpl_plan') {
    vars.elozo_terv = plan && plan.temakorok && plan.temakorok.length ? plan.temakorok.map(function (t) { return t.nev; }).join('; ') : '';
    vars.indoklas = reason || 'nincs külön kérés, készíts egy eltérő, jobb változatot';
  } else {
    var t = o.topic || {};
    vars.temakor = tplTopicLine_(t) + ' (magyar kifejezések: ' + (t.kereses_hu || []).join(', ') + '; angol: ' + (t.kereses_en || []).join(', ') + ')';
    vars.tobbi_temakor = (plan && plan.temakorok || []).filter(function (x) { return x.id !== t.id; }).map(tplTopicLine_).join(' | ') || 'nincs';
    vars.indoklas = reason;
  }
  return renderPrompt_(ss, key, vars);
}

/**
 * Kitöltött előnézet: pontosan ez menne a modellnek. Nem hív modellt.
 * args: {tpl_id, key: 'tpl_plan'|'tpl_topic', topic_id, indoklas}
 */
function tplPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = readTable_(ss, 'templates').filter(function (r) { return String(r.tpl_id) === String(a.tpl_id); })[0];
  if (!row || (String(row.owner) !== s.u && s.r !== 'admin')) throw new Error('A sablon nem található.');
  var key = a.key === 'tpl_topic' ? 'tpl_topic' : 'tpl_plan';
  var f = safeJson_(row.fields_json, {});
  var plan = safeJson_(row.plan_json, null);
  var topic = key === 'tpl_topic' ? (plan && plan.temakorok || []).filter(function (t) { return t.id === a.topic_id; })[0] : null;
  if (key === 'tpl_topic' && !topic) throw new Error('A témakör nem található.');
  var pr = tplRender_(ss, key, f, plan, { indoklas: a.indoklas, topic: topic });
  var def = PROMPTS[key], cur = getPrompt_(ss, key);
  var vars = tplPromptVars_(f);
  var parts = def.parts.filter(function (p) {
    if (!p.cond) return true;
    if (key === 'tpl_plan' && p.cond === 'elozo_terv') return !!(plan && plan.temakorok && plan.temakorok.length);
    if (p.cond === 'indoklas') return !!String(a.indoklas || '').trim();
    return true;
  }).map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; });
  return { key: key, name: def.name, version: pr.version, system: pr.system, user: pr.user, parts: parts, vars: vars,
           learned_on: cur.learned_on };
}

/** Az aktív sablon (a gyűjtés későbbi lépései használják). */
function tplActiveOf_(ss, owner) {
  var r = tplRows_(ss, owner).filter(function (x) { return tplBool_(x.active); })[0];
  return r ? tplOut_(r) : null;
}
