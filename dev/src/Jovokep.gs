/**
 * FMCG Eseményradar: Hatás és forgatókönyvek (1.4.1-es kiegészítés)
 *
 * Külön szkriptfájl ugyanabban az Apps Script projektben, a Kód.gs és a Kutatoi.gs UTÁN (új fájlként hozzáadva ez automatikus).
 * A többi fájl változatlan marad; ez a fájl a globális objektumokat bővíti (ACTIONS, SCHEMA, PROMPTS, config-kulcsok).
 *
 * Folyamat (a felület vezérli, lépésenként külön hívás, így egyik sem éri el a 6 perces korlátot):
 *   1. scPlan   : a szűrt eseményekből hajtóerők (hatás x bizonytalanság), előre meghatározott elemek, a két kritikus
 *                 bizonytalanság tengelye, a 2x2 négy forgatókönyvének váza és a közös kulcsváltozók (szimulációs paraméterek)
 *   2. scDetail : forgatókönyvenként (párhuzamosan) narratíva, útvonal, jelzőfények, következmények, paraméter-tartományok,
 *                 kutatási kérdések
 *   3. scStress : döntési opciók stressztesztje a négy forgatókönyvben, minden forgatókönyvben jó lépések, figyelési terv
 * A már elkészült mélyfúrások kutatási változói automatikusan bekerülnek (ingyenes).
 */

if (typeof ACTIONS === 'undefined' || typeof PROMPTS === 'undefined' || typeof rbEvents_ === 'undefined') {
  throw new Error('A Jovokep.gs fájlnak a Kód.gs és a Kutatoi.gs után kell következnie a projekt fájllistájában.');
}

APP_VERSION = '1.4.1';

SCHEMA.scenarios = ['sc_id', 'created_at', 'created_by', 'horizon', 'role', 'company', 'profile_text', 'filter_json', 'event_count',
                    'dd_count', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms', 'content_json', 'content_json2', 'content_json3'];
SCHEMA.sc_parts = ['sp_id', 'sc_id', 'part', 'created_at', 'created_by', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
                   'content_json', 'content_json2', 'content_json3'];

CONFIG_V13.push(
  { key: 'MODEL_SCENARIO', value: 'claude-sonnet-5-5', note: 'Hatás és forgatókönyvek alapértelmezett modellje' },
  { key: 'SC_USER_DAILY', value: 3, note: 'Egy felhasználói (hallgatói) fiók naponta legfeljebb ennyi új forgatókönyv-elemzést indíthat' }
);

var SC_HORIZONS = { '6': '6 hónap', '12': '12 hónap', '36': '3 év' };
var SC_CODES = ['A', 'B', 'C', 'D'];
var SC_CATS = ['tarsadalmi', 'technologiai', 'gazdasagi', 'kornyezeti', 'politikai_szabalyozasi'];
var SC_CELL = 48000;
var SC_NODASH = 'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.';
var SC_SZEREP = 'Te egy FMCG-kereskedelemre szakosodott stratégiai előrejelző (foresight) elemző vagy. Magyar kereskedelmi vállalatok vezetőinek, akik üzleti doktori kutatást is folytatnak, készítesz hatáselemzést és forgatókönyveket a szektor friss fejleményeiből. Magyarul írsz, egy jó stratégiai tanácsadó igényességével: konkrétan, érvelve, a bizonytalanságot őszintén kezelve.';

/* =========================================================================
 * Promptok
 * ========================================================================= */

PROMPTS.sc_plan = {
  name: 'Forgatókönyvek: hajtóerők és váz',
  where: 'Hatás és forgatókönyvek fül, első lépés: a szűrt eseményekből hajtóerők (hatás és bizonytalanság), előre meghatározott elemek, a két kritikus bizonytalanság tengelye, a 2x2 négy forgatókönyvének váza és a közös kulcsváltozók. A felhasználói üzenet (horizont, nézőpont, események, forráslista, mélyfúrások változói) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system', text: SC_SZEREP },
    { id: 'feladat', label: 'Feladat', role: 'system',
      text: 'Feladat: a megadott eseményekből azonosítsd a magyar FMCG-kereskedelem jövőjét a megadott időhorizonton alakító hajtóerőket, értékeld a hatásukat és a bizonytalanságukat, majd a két legkritikusabb bizonytalanságból építs 2x2-es forgatókönyv-keretet. Ez a váz: a forgatókönyveket egy következő lépés dolgozza ki részletesen.' },
    { id: 'szabalyok', label: 'Szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Minden hajtóerőt a fejlemények indokoljanak: add meg a forráslista sorszámait. Az eseményekről saját tudásból nem adhatsz hozzá tényt, dátumot vagy számot. Általános közgazdasági és szakmai összefüggéseket használhatsz.',
        '2. A hatás (1-5) azt méri, mennyire alakítja a hajtóerő a magyar FMCG-kereskedelmet a horizonton; a bizonytalanság (1-5) azt, mennyire kiszámíthatatlan a kimenete. A skálát használd ki, ne értékelj mindent 3-4-re.',
        '3. Az előre meghatározott elemek nagy hatású, de kis bizonytalanságú fejlemények: ezek minden forgatókönyvben érvényesek.',
        '4. A két tengely a két legnagyobb hatású és legbizonytalanabb hajtóerőből (vagy azok összevonásából) álljon, és a kettő legyen egymástól lényegében független. Mindkét pólus legyen hihető, konkrét, és ne értéket (jó vagy rossz) fejezzen ki, hanem állapotot.',
        '5. A négy forgatókönyv a két tengely négy kombinációja, mindegyik pontosan egyszer. A név legyen rövid és emlékezetes. A forgatókönyvek nem előrejelzések és nem valószínűségek: hihető, belsőleg következetes jövőképek.',
        '6. A kulcsváltozók 4-6 olyan, számszerűen mérhető mutató legyenek, amelyek mind a négy forgatókönyvben értelmezhetők, és egy szimulációs vagy előrejelző modellben paraméterként használhatók (például élelmiszer-árindex, akciós értékesítési arány, saját márkás részesedés, kiskereskedelmi forgalom volumene, beszerzési költség, készletszint). A jelenlegi szintet csak akkor add meg, ha az eseményekben szerepel; különben írd: nincs adat.',
        '7. Ha a nézőpont (szerepkör, cégtípus) meg van adva, a hajtóerők válogatásánál és súlyozásánál vedd figyelembe, de a kép maradjon ágazati.',
        '8. ' + SC_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
      text: [
        'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"cim": string, "helyzetkep": string (4-6 mondat: mit mutat a fejleménykép a horizontra nézve), "hajtoerok": [{"nev": string, "kategoria": "tarsadalmi"|"technologiai"|"gazdasagi"|"kornyezeti"|"politikai_szabalyozasi", "leiras": string (1-2 mondat), "hatas": 1-5, "bizonytalansag": 1-5, "elsodleges_hatas": string (1 mondat), "masodlagos_hatas": string (1 mondat, a továbbgyűrűző hatás), "forrasok": [szám]}] (6-10), "elore_meghatarozott": [{"elem": string, "indoklas": string, "forrasok": [szám]}] (2-4), "tengelyek": [{"nev": string, "polus_minusz": string, "polus_plusz": string, "indoklas": string}] (pontosan 2), "forgatokonyvek": [{"kod": "A"|"B"|"C"|"D", "tengely1": "+"|"-", "tengely2": "+"|"-", "nev": string, "egy_mondatban": string}] (pontosan 4), "kulcsvaltozok": [{"valtozo": string, "mertekegyseg": string, "jelenlegi_szint": string, "adatforras": string}] (4-6), "forraskritika": string (1-2 mondat)}'
      ].join('\n') }
  ]
};

PROMPTS.sc_detail = {
  name: 'Forgatókönyvek: egy forgatókönyv kidolgozása',
  where: 'Hatás és forgatókönyvek fül, második lépés: forgatókönyvenként külön hívás (párhuzamosan). Narratíva, útvonal, jelzőfények, következmények, paraméter-tartományok, kutatási kérdések. A felhasználói üzenet (a váz, a többi forgatókönyv, a kulcsváltozók, események, forráslista) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system', text: SC_SZEREP },
    { id: 'feladat', label: 'Feladat', role: 'system',
      text: 'Feladat: egy 2x2-es forgatókönyv-keret egyik forgatókönyvét dolgozod ki: hogyan néz ki a magyar FMCG-kereskedelem a horizont végén, hogyan jut el oda, mely korai jelek utalnak rá, mit jelent a szereplőknek, és milyen értéktartományokat vesznek fel benne a közös kulcsváltozók.' },
    { id: 'szabalyok', label: 'Szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. A forgatókönyv legyen belsőleg következetes, illeszkedjen a két tengely kijelölt pólusaihoz, és tartalmazza az előre meghatározott elemeket. Világosan különbözzön a többi forgatókönyvtől.',
        '2. A narratíva a horizont végéről írja le a piacot, jelen időben, és mondja el, milyen fejlemények vezettek ide. Az eseményekre csak a forráslista sorszámával hivatkozz; róluk tényt vagy számot saját tudásból ne adj hozzá.',
        '3. A jelzőfények konkrét, figyelhető korai jelek legyenek (mutató, döntés, bejelentés, adatközlés), megnevezve, hol vagy miben figyelhetők.',
        '4. A következményeknél a kereskedelmi működés területeit vedd sorra (árazás és promóció, beszerzés és beszállítók, kínálat és saját márka, bolti működés és munkaerő, ellátási lánc, fogyasztói kereslet). Ha a nézőpont meg van adva, az ő szemszögéből írj.',
        '5. A paramétereknél minden megadott kulcsváltozóhoz adj egy alsó és felső értéket ebben a forgatókönyvben, a horizont végére. Ha a jelenlegi szint ismert, abszolút értékben; ha nem, a mai szinthez képesti százalékos változásként (mertekegyseg: % a mai szinthez képest). Ezek a forgatókönyv feltevései, nem előrejelzések: indokold őket röviden. A változók nevét pontosan a megadott formában használd.',
        '6. A kutatási kérdések olyanok legyenek, amelyeket egy üzleti doktori kutatás empirikusan vizsgálhat, ha ez a forgatókönyv kezd kibontakozni.',
        '7. ' + SC_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja, a felület ezt jeleníti meg.',
      text: [
        'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"narrativa": string (6-9 mondat), "utvonal": [{"idoszak": string, "fejlemeny": string}] (3-4, időrendben), "jelzofenyek": [{"jel": string, "mit_figyeljunk": string, "forrasok": [szám]}] (3-4), "kovetkezmenyek": [{"terulet": string, "hatas": string (1-2 mondat), "irany": "kedvezo"|"kedvezotlen"|"vegyes"}] (3-5), "lehetosegek": [string] (2-3), "kockazatok": [string] (2-3), "parameterek": [{"valtozo": string, "also": szám, "felso": szám, "mertekegyseg": string, "irany": "no"|"csokken"|"stagnal"|"ingadozik", "indoklas": string (1 mondat)}], "kutatasi_kerdesek": [string] (1-2), "forrasok": [szám]}'
      ].join('\n') }
  ]
};

PROMPTS.sc_stress = {
  name: 'Forgatókönyvek: döntési stresszteszt',
  where: 'Hatás és forgatókönyvek fül, harmadik lépés: stratégiai döntési opciók értékelése mind a négy forgatókönyvben, minden forgatókönyvben jó lépések és figyelési terv. A felhasználói üzenet (nézőpont, tengelyek, a négy kidolgozott forgatókönyv) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system', text: SC_SZEREP },
    { id: 'feladat', label: 'Feladat', role: 'system',
      text: 'Feladat: fogalmazz meg 4-6 valós stratégiai döntési opciót egy magyar FMCG-kereskedelmi szereplő számára, és mindegyiket értékeld mind a négy forgatókönyvben (stresszteszt). Ebből derül ki, mely lépések robusztusak, és melyek csak bizonyos jövőkben működnek.' },
    { id: 'szabalyok', label: 'Szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Az opciók legyenek konkrétak és egymástól eltérők (például árazási stratégia, saját márka bővítése, beszállítói szerződések átalakítása, készlet- és ellátásilánc-tartalék, digitális vagy automatizálási beruházás, kínálatszűkítés). Ha a nézőpont meg van adva, az ő döntési körébe tartozzanak.',
        '2. Minden opciót mind a négy forgatókönyvben értékelj (kedvezo, semleges, kedvezotlen), egy-egy mondatos indoklással, a forgatókönyvek tartalmára építve.',
        '3. A no_regret lépések olyanok legyenek, amelyek mind a négy forgatókönyvben hasznosak.',
        '4. A figyelési terv a négy forgatókönyv jelzőfényeiből a legfontosabbakat foglalja össze, gyakorisággal.',
        '5. ' + SC_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja, a felület ezt jeleníti meg.',
      text: [
        'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"dontesi_opciok": [{"opcio": string, "leiras": string (1-2 mondat), "ertekeles": [{"kod": "A"|"B"|"C"|"D", "ertek": "kedvezo"|"semleges"|"kedvezotlen", "indoklas": string}], "megjegyzes": string (1 mondat: mitől függ, hogyan tehető robusztusabbá)}] (4-6), "no_regret": [string] (2-3), "figyelesi_terv": [{"jel": string, "forgatokonyv": "A"|"B"|"C"|"D", "gyakorisag": string}] (3-5), "osszegzes": string (3-4 mondat)}'
      ].join('\n') }
  ]
};

PROMPT_KEYS.push('sc_plan', 'sc_detail', 'sc_stress');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.scPlan = function (t, a) { return scPlan_(t, a); };
ACTIONS.scDetail = function (t, a) { return scDetail_(t, a); };
ACTIONS.scStress = function (t, a) { return scStress_(t, a); };
ACTIONS.scGet = function (t, a) { return scGet_(t, a); };
ACTIONS.scList = function (t) { return scList_(t); };
ACTIONS.scMeta = function (t) { return scMeta_(t); };

function scMeta_(token) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  return { horizons: SC_HORIZONS, defaultModel: cfgVal_(ss, 'MODEL_SCENARIO', 'claude-sonnet-5-5'), quota: scQuota_(ss, s) };
}

function scQuota_(ss, s) {
  if (s.r === 'admin') return { limit: null, used: 0, left: null };
  var limit = Number(cfgVal_(ss, 'SC_USER_DAILY', 3)), today = todayStr_();
  var used = readTable_(ss, 'scenarios').filter(function (r) { return r.created_by === s.u && String(r.created_at).slice(0, 10) === today; }).length;
  return { limit: limit, used: used, left: Math.max(0, limit - used) };
}

function scNum_(x, lo, hi, d) { var n = Math.round(Number(x)); return n >= lo && n <= hi ? n : d; }
function scArr_(x, n) { return (Array.isArray(x) ? x : []).map(String).filter(function (v) { return v && v !== 'undefined'; }).slice(0, n); }
function scView_(sc) {
  return { horizont: SC_HORIZONS[String(sc.horizon)] || '12 hónap',
           nezopont: (sc.role || sc.company) ? { szerepkor: sc.role || 'nincs megadva', ceg_tipusa: sc.company || 'nincs megadva', pontositas: sc.profile_text || 'nincs' } : 'ágazati (FMCG-kereskedelem, Magyarország)' };
}

function scRead_(ss, id) {
  var row = readTable_(ss, 'scenarios').filter(function (r) { return String(r.sc_id) === String(id); })[0];
  if (!row) throw new Error('A forgatókönyv-elemzés nem található.');
  row.content = safeJson_(String(row.content_json || '') + String(row.content_json2 || '') + String(row.content_json3 || ''), {});
  return row;
}

function scCheckOwner_(s, sc, refresh) {
  if (refresh && s.r !== 'admin') throw new Error('Újragenerálni csak admin tud.');
  if (s.r !== 'admin' && sc.created_by !== s.u) throw new Error('Ezt a lépést csak az elemzés készítője vagy admin indíthatja.');
}

function scParts_(ss, id) {
  var out = {};
  readTable_(ss, 'sc_parts').forEach(function (r) {
    if (String(r.sc_id) !== String(id)) return;
    out[r.part] = { content: safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), null),
                    model: r.model, prompt_ver: r.prompt_ver, created_at: r.created_at, created_by: r.created_by,
                    cost_usd: Number(r.cost_usd || 0), ms: Number(r.ms || 0), cached: true };
  });
  return out;
}

function scStorePart_(ss, id, part, s, meta, content) {
  var str = JSON.stringify(content);
  if (str.length > SC_CELL * 3) throw new Error('Az eredmény túl nagy a tároláshoz.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRow_(ss, 'sc_parts', { sp_id: 'P' + Date.now() + Math.floor(Math.random() * 1000), sc_id: id, part: part, created_at: nowStr_(),
      created_by: s.u, model: meta.model, prompt_ver: meta.prompt_ver, ok: true, cost_usd: meta.cost, ms: meta.ms,
      content_json: str.slice(0, SC_CELL), content_json2: str.slice(SC_CELL, SC_CELL * 2), content_json3: str.slice(SC_CELL * 2) });
  } finally {
    lock.releaseLock();
  }
  return { content: content, model: meta.model, prompt_ver: meta.prompt_ver, created_at: nowStr_(), created_by: s.u,
           cost_usd: meta.cost, ms: meta.ms, cached: false };
}

function scSummary_(r, content) {
  return { sc_id: r.sc_id, created_at: r.created_at, created_by: r.created_by, horizon: String(r.horizon || '12'),
           horizon_label: SC_HORIZONS[String(r.horizon)] || '12 hónap', role: r.role || '', company: r.company || '', profile_text: r.profile_text || '',
           filter: safeJson_(r.filter_json, {}), event_count: Number(r.event_count || 0), dd_count: Number(r.dd_count || 0),
           model: r.model, prompt_ver: r.prompt_ver, cost_usd: Number(r.cost_usd || 0), ms: Number(r.ms || 0),
           plan: content ? content.plan : null, sources: content ? content.sources : [] };
}

/**
 * 1. lépés. args: {horizon: '6'|'12'|'36', role, company, text, filter: {days, geo, topics, batch}, model}
 */
function scPlan_(token, a) {
  var s = requireSession_(token);
  var horizon = SC_HORIZONS[String(a.horizon)] ? String(a.horizon) : '12';
  var role = String(a.role || '').slice(0, 120).trim(), company = String(a.company || '').slice(0, 120).trim();
  var text = String(a.text || '').slice(0, 1200).trim();
  var ss = db_();
  ensureSchema_(ss);
  var q = scQuota_(ss, s);
  if (q.limit !== null && q.left <= 0) throw new Error('Ma már ' + q.used + ' forgatókönyv-elemzést indítottál (napi keret: ' + q.limit + '). A korábbiak továbbra is megnyithatók.');
  var cfg = config_(ss);
  var ev = rbEvents_(ss, a.filter || {}, cfg);
  var sc = { horizon: horizon, role: role, company: company, profile_text: text };
  var pr = renderPrompt_(ss, 'sc_plan', {});
  var user = JSON.stringify({ mai_datum: todayStr_(), idohorizont: scView_(sc).horizont, nezopont: scView_(sc).nezopont,
    esemenyek_idoablaka_napok: ev.filter.days, esemenyek: ev.blocks, forraslista: ev.srcList, melyfurasi_valtozok: ev.ddVars });
  var model = pickModel_(a.model, cfg.MODEL_SCENARIO, s);
  var res = callClaude_(ss, s.u, 'forgatokonyv:vaz', model, pr.system, user, 10000);
  var p = parseJsonLoose_(res.text);
  if (!p || !Array.isArray(p.hajtoerok) || !p.hajtoerok.length || !Array.isArray(p.tengelyek) || p.tengelyek.length < 2) {
    throw new Error('A váz nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var n = ev.srcList.length;
  var combos = [['+', '+'], ['+', '-'], ['-', '+'], ['-', '-']], used = {};
  var fc = (Array.isArray(p.forgatokonyvek) ? p.forgatokonyvek : []).filter(function (f) { return f && f.nev; }).slice(0, 4).map(function (f, i) {
    var t1 = f.tengely1 === '-' ? '-' : '+', t2 = f.tengely2 === '-' ? '-' : '+';
    if (used[t1 + t2]) { var free = combos.filter(function (c) { return !used[c[0] + c[1]]; })[0]; t1 = free[0]; t2 = free[1]; }
    used[t1 + t2] = true;
    return { kod: SC_CODES[i], tengely1: t1, tengely2: t2, nev: String(f.nev), egy_mondatban: String(f.egy_mondatban || '') };
  });
  if (fc.length < 4) throw new Error('A váz nem tartalmazott négy forgatókönyvet. Próbáld újra.');
  var plan = {
    cim: String(p.cim || 'Hatás és forgatókönyvek'), helyzetkep: String(p.helyzetkep || ''), forraskritika: String(p.forraskritika || ''),
    hajtoerok: p.hajtoerok.filter(function (d) { return d && d.nev; }).slice(0, 10).map(function (d) {
      return { nev: String(d.nev), kategoria: SC_CATS.indexOf(d.kategoria) >= 0 ? d.kategoria : 'gazdasagi', leiras: String(d.leiras || ''),
               hatas: scNum_(d.hatas, 1, 5, 3), bizonytalansag: scNum_(d.bizonytalansag, 1, 5, 3),
               elsodleges_hatas: String(d.elsodleges_hatas || ''), masodlagos_hatas: String(d.masodlagos_hatas || ''), forrasok: rbRefs_(d.forrasok, n) };
    }),
    elore_meghatarozott: (Array.isArray(p.elore_meghatarozott) ? p.elore_meghatarozott : []).filter(function (x) { return x && x.elem; }).slice(0, 4)
      .map(function (x) { return { elem: String(x.elem), indoklas: String(x.indoklas || ''), forrasok: rbRefs_(x.forrasok, n) }; }),
    tengelyek: p.tengelyek.slice(0, 2).map(function (t) {
      t = t || {}; return { nev: String(t.nev || ''), polus_minusz: String(t.polus_minusz || ''), polus_plusz: String(t.polus_plusz || ''), indoklas: String(t.indoklas || '') };
    }),
    forgatokonyvek: fc,
    kulcsvaltozok: (Array.isArray(p.kulcsvaltozok) ? p.kulcsvaltozok : []).filter(function (x) { return x && x.valtozo; }).slice(0, 6).map(function (x) {
      return { valtozo: String(x.valtozo), mertekegyseg: String(x.mertekegyseg || ''), jelenlegi_szint: String(x.jelenlegi_szint || 'nincs adat'), adatforras: String(x.adatforras || '') };
    })
  };
  var id = 'S' + Date.now();
  var content = JSON.stringify({ plan: plan, sources: ev.srcList, blocks: ev.blocks, ddVars: ev.ddVars });
  var created = nowStr_();
  appendRow_(ss, 'scenarios', { sc_id: id, created_at: created, created_by: s.u, horizon: horizon, role: role, company: company, profile_text: text,
    filter_json: JSON.stringify(ev.filter), event_count: ev.blocks.length, dd_count: ev.ddVars.length, model: model, prompt_ver: pr.version,
    ok: true, cost_usd: res.cost, ms: res.ms,
    content_json: content.slice(0, SC_CELL), content_json2: content.slice(SC_CELL, SC_CELL * 2), content_json3: content.slice(SC_CELL * 2, SC_CELL * 3) });
  var row = { sc_id: id, created_at: created, created_by: s.u, horizon: horizon, role: role, company: company, profile_text: text,
    filter_json: JSON.stringify(ev.filter), event_count: ev.blocks.length, dd_count: ev.ddVars.length, model: model, prompt_ver: pr.version, cost_usd: res.cost, ms: res.ms };
  return { sc: scSummary_(row, { plan: plan, sources: ev.srcList }), parts: {}, quota: scQuota_(ss, s) };
}

/**
 * 2. lépés, forgatókönyvenként. args: {sc_id, idx: 0..3, model, refresh}
 */
function scDetail_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var sc = scRead_(ss, a.sc_id);
  var idx = Math.round(Number(a.idx));
  var plan = sc.content.plan || {};
  var f = (plan.forgatokonyvek || [])[idx];
  if (!f) throw new Error('Nincs ilyen forgatókönyv.');
  var part = 'fk' + idx;
  if (!a.refresh) {
    var have = scParts_(ss, sc.sc_id)[part];
    if (have) return { part: part, result: have };
  }
  scCheckOwner_(s, sc, a.refresh);
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'sc_detail', {});
  var src = sc.content.sources || [];
  var t = plan.tengelyek || [];
  var user = JSON.stringify({
    mai_datum: todayStr_(), idohorizont: scView_(sc).horizont, nezopont: scView_(sc).nezopont, helyzetkep: plan.helyzetkep,
    hajtoerok: plan.hajtoerok, elore_meghatarozott_elemek: plan.elore_meghatarozott,
    tengelyek: t,
    kidolgozando_forgatokonyv: { kod: f.kod, nev: f.nev, egy_mondatban: f.egy_mondatban,
      tengely1_polus: t[0] ? (f.tengely1 === '+' ? t[0].polus_plusz : t[0].polus_minusz) : '',
      tengely2_polus: t[1] ? (f.tengely2 === '+' ? t[1].polus_plusz : t[1].polus_minusz) : '' },
    tobbi_forgatokonyv: (plan.forgatokonyvek || []).filter(function (x, i) { return i !== idx; }).map(function (x) { return { kod: x.kod, nev: x.nev, egy_mondatban: x.egy_mondatban }; }),
    kulcsvaltozok: plan.kulcsvaltozok,
    esemenyek: sc.content.blocks || [], forraslista: src, melyfurasi_valtozok: sc.content.ddVars || []
  });
  var model = pickModel_(a.model, sc.model || cfg.MODEL_SCENARIO, s);
  var res = callClaude_(ss, s.u, 'forgatokonyv:' + f.kod, model, pr.system, user, 9000);
  var p = parseJsonLoose_(res.text);
  if (!p || !p.narrativa) {
    throw new Error('A(z) ' + f.kod + ' forgatókönyv kidolgozása nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var n = src.length;
  var names = {}; (plan.kulcsvaltozok || []).forEach(function (k) { names[String(k.valtozo).toLowerCase()] = k.valtozo; });
  var num = function (x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    var c = String(x == null ? '' : x).replace(',', '.').replace(/[^0-9.+-]/g, '');
    if (!/\d/.test(c)) return null;
    var v = parseFloat(c); return isFinite(v) ? v : null;
  };
  var out = {
    narrativa: String(p.narrativa || ''),
    utvonal: (Array.isArray(p.utvonal) ? p.utvonal : []).filter(function (x) { return x && x.fejlemeny; }).slice(0, 5)
      .map(function (x) { return { idoszak: String(x.idoszak || ''), fejlemeny: String(x.fejlemeny) }; }),
    jelzofenyek: (Array.isArray(p.jelzofenyek) ? p.jelzofenyek : []).filter(function (x) { return x && x.jel; }).slice(0, 5)
      .map(function (x) { return { jel: String(x.jel), mit_figyeljunk: String(x.mit_figyeljunk || ''), forrasok: rbRefs_(x.forrasok, n) }; }),
    kovetkezmenyek: (Array.isArray(p.kovetkezmenyek) ? p.kovetkezmenyek : []).filter(function (x) { return x && x.hatas; }).slice(0, 6)
      .map(function (x) { return { terulet: String(x.terulet || ''), hatas: String(x.hatas), irany: ['kedvezo', 'kedvezotlen', 'vegyes'].indexOf(x.irany) >= 0 ? x.irany : 'vegyes' }; }),
    lehetosegek: scArr_(p.lehetosegek, 4), kockazatok: scArr_(p.kockazatok, 4),
    parameterek: (Array.isArray(p.parameterek) ? p.parameterek : []).filter(function (x) { return x && x.valtozo; }).slice(0, 8).map(function (x) {
      var lo = num(x.also), hi = num(x.felso);
      if (lo !== null && hi !== null && lo > hi) { var tmp = lo; lo = hi; hi = tmp; }
      return { valtozo: names[String(x.valtozo).toLowerCase()] || String(x.valtozo), also: lo, felso: hi, mertekegyseg: String(x.mertekegyseg || ''),
               irany: ['no', 'csokken', 'stagnal', 'ingadozik'].indexOf(x.irany) >= 0 ? x.irany : 'stagnal', indoklas: String(x.indoklas || '') };
    }),
    kutatasi_kerdesek: scArr_(p.kutatasi_kerdesek, 3),
    forrasok: rbRefs_(p.forrasok, n),
    _csonka: res.stop === 'max_tokens'
  };
  var stored = scStorePart_(ss, sc.sc_id, part, s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, out);
  return { part: part, result: stored };
}

/** Robusztusság az értékelésekből (nem a modell dönti el, hogy a négy forgatókönyvvel következetes legyen). */
function scRobust_(ert) {
  var k = 0, b = 0;
  ert.forEach(function (e) { if (e.ertek === 'kedvezo') k++; if (e.ertek === 'kedvezotlen') b++; });
  if (b === 0 && k >= 2) return 'robusztus';
  if (b >= 2) return 'kockazatos';
  return 'felteteles';
}

/**
 * 3. lépés. args: {sc_id, model, refresh}
 */
function scStress_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var sc = scRead_(ss, a.sc_id);
  var parts = scParts_(ss, sc.sc_id), plan = sc.content.plan || {};
  if (!a.refresh && parts.stressz) return { part: 'stressz', result: parts.stressz };
  var fks = (plan.forgatokonyvek || []).map(function (f, i) { return { f: f, d: parts['fk' + i] && parts['fk' + i].content }; });
  if (!fks.length || fks.some(function (x) { return !x.d; })) throw new Error('A stresszteszthez előbb mind a négy forgatókönyv kidolgozásának el kell készülnie.');
  scCheckOwner_(s, sc, a.refresh);
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'sc_stress', {});
  var user = JSON.stringify({
    mai_datum: todayStr_(), idohorizont: scView_(sc).horizont, nezopont: scView_(sc).nezopont,
    tengelyek: plan.tengelyek, elore_meghatarozott_elemek: plan.elore_meghatarozott,
    forgatokonyvek: fks.map(function (x) {
      return { kod: x.f.kod, nev: x.f.nev, egy_mondatban: x.f.egy_mondatban, narrativa: x.d.narrativa, kovetkezmenyek: x.d.kovetkezmenyek,
               jelzofenyek: x.d.jelzofenyek.map(function (j) { return j.jel; }), parameterek: x.d.parameterek };
    })
  });
  var model = pickModel_(a.model, sc.model || cfg.MODEL_SCENARIO, s);
  var res = callClaude_(ss, s.u, 'forgatokonyv:stresszteszt', model, pr.system, user, 8000);
  var p = parseJsonLoose_(res.text);
  if (!p || !Array.isArray(p.dontesi_opciok) || !p.dontesi_opciok.length) {
    throw new Error('A stresszteszt nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var codes = (plan.forgatokonyvek || []).map(function (f) { return f.kod; });
  var out = {
    dontesi_opciok: p.dontesi_opciok.filter(function (o) { return o && o.opcio; }).slice(0, 6).map(function (o) {
      var by = {}; (Array.isArray(o.ertekeles) ? o.ertekeles : []).forEach(function (e) { if (e && codes.indexOf(e.kod) >= 0 && !by[e.kod]) by[e.kod] = e; });
      var ert = codes.map(function (c) {
        var e = by[c] || {};
        return { kod: c, ertek: ['kedvezo', 'semleges', 'kedvezotlen'].indexOf(e.ertek) >= 0 ? e.ertek : 'semleges', indoklas: String(e.indoklas || '') };
      });
      return { opcio: String(o.opcio), leiras: String(o.leiras || ''), ertekeles: ert, robusztussag: scRobust_(ert), megjegyzes: String(o.megjegyzes || '') };
    }),
    no_regret: scArr_(p.no_regret, 4),
    figyelesi_terv: (Array.isArray(p.figyelesi_terv) ? p.figyelesi_terv : []).filter(function (x) { return x && x.jel; }).slice(0, 6)
      .map(function (x) { return { jel: String(x.jel), forgatokonyv: codes.indexOf(x.forgatokonyv) >= 0 ? x.forgatokonyv : '', gyakorisag: String(x.gyakorisag || '') }; }),
    osszegzes: String(p.osszegzes || ''),
    _csonka: res.stop === 'max_tokens'
  };
  var stored = scStorePart_(ss, sc.sc_id, 'stressz', s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, out);
  return { part: 'stressz', result: stored };
}

/** args: {sc_id}. Az elemzés és minden kész része. Nem hív modellt. */
function scGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var sc = scRead_(ss, a.sc_id);
  return { sc: scSummary_(sc, sc.content), parts: scParts_(ss, sc.sc_id), quota: scQuota_(ss, s) };
}

function scList_(token) {
  requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var done = {};
  readTable_(ss, 'sc_parts').forEach(function (r) { (done[r.sc_id] = done[r.sc_id] || {})[r.part] = true; });
  return readTable_(ss, 'scenarios').slice(-30).reverse().map(function (r) {
    var c = safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), {});
    var x = scSummary_(r, null);
    x.cim = (c.plan && c.plan.cim) || '';
    x.parts = done[r.sc_id] || {};
    return x;
  });
}

/* =========================================================================
 * Visszajelzés: a Kód.gs (és a Kutatoi.gs) függvényeinek bővítése
 * Típusok: fk_vaz (hajtóerők és váz, sc_plan), fk_reszlet (egy forgatókönyv, sc_detail; azonosító: <sc_id>:fk<0-3>),
 *          fk_stressz (döntési stresszteszt, sc_stress)
 * ========================================================================= */

FEEDBACK_TYPES.push('fk_vaz', 'fk_reszlet', 'fk_stressz');

function scFbSplit_(type, id) {
  var m = String(id).match(/^(S\d+)(?::(fk[0-3]))?$/);
  if (!m || (type === 'fk_reszlet') !== !!m[2]) throw new Error('Érvénytelen visszajelzési cél.');
  return { sc: m[1], part: type === 'fk_reszlet' ? m[2] : (type === 'fk_stressz' ? 'stressz' : '') };
}

var scOrigFeedbackTarget_ = feedbackTarget_;
feedbackTarget_ = function (ss, type, id) {
  if (['fk_vaz', 'fk_reszlet', 'fk_stressz'].indexOf(type) < 0) return scOrigFeedbackTarget_(ss, type, id);
  var x = scFbSplit_(type, id), sc = scRead_(ss, x.sc);
  if (type === 'fk_vaz') return { key: 'sc_plan', ver: sc.prompt_ver };
  var p = scParts_(ss, x.sc)[x.part];
  if (!p) throw new Error(type === 'fk_stressz' ? 'Ehhez az elemzéshez még nincs stresszteszt.' : 'Ez a forgatókönyv még nincs kidolgozva.');
  return { key: type === 'fk_stressz' ? 'sc_stress' : 'sc_detail', ver: p.prompt_ver };
};

var scOrigTargetLabels_ = targetLabels_;
targetLabels_ = function (ss) {
  var out = scOrigTargetLabels_(ss);
  readTable_(ss, 'scenarios').forEach(function (r) {
    var c = safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), {}), pl = c.plan || {};
    var base = (pl.cim || 'Forgatókönyvek') + ' (' + String(r.created_at).slice(0, 16) + ')';
    out['fk_vaz:' + r.sc_id] = 'Váz: ' + base;
    out['fk_stressz:' + r.sc_id] = 'Stresszteszt: ' + base;
    (pl.forgatokonyvek || []).forEach(function (f, i) { out['fk_reszlet:' + r.sc_id + ':fk' + i] = f.kod + ' ' + f.nev + ': ' + base; });
  });
  return out;
};

var scOrigFeedbackDigest_ = feedbackDigest_;
feedbackDigest_ = function (ss, key, limit) {
  if (['sc_plan', 'sc_detail', 'sc_stress'].indexOf(key) < 0) return scOrigFeedbackDigest_(ss, key, limit);
  var types = { sc_plan: 'fk_vaz', sc_detail: 'fk_reszlet', sc_stress: 'fk_stressz' };
  var fb = readTable_(ss, 'feedback').filter(function (f) { return f.prompt_key === key && f.target_type === types[key]; })
    .sort(function (a, b) { return String(a.ts) < String(b.ts) ? 1 : -1; }).slice(0, limit);
  return fb.map(function (f) {
    var ctx = {};
    try {
      var x = scFbSplit_(f.target_type, f.target_id), sc = scRead_(ss, x.sc), pl = sc.content.plan || {}, parts = scParts_(ss, x.sc);
      ctx = { horizont: SC_HORIZONS[String(sc.horizon)] || sc.horizon, nezopont: [sc.role, sc.company].filter(String).join(', ') || 'ágazati' };
      if (key === 'sc_plan') {
        ctx.cim = pl.cim; ctx.helyzetkep = pl.helyzetkep;
        ctx.hajtoerok = (pl.hajtoerok || []).map(function (h) { return h.nev + ' (hatás ' + h.hatas + ', bizonytalanság ' + h.bizonytalansag + ')'; });
        ctx.tengelyek = (pl.tengelyek || []).map(function (t) { return t.nev + ': ' + t.polus_minusz + ' / ' + t.polus_plusz; });
        ctx.forgatokonyvek = (pl.forgatokonyvek || []).map(function (s) { return s.kod + ' ' + s.nev + ': ' + s.egy_mondatban; });
        ctx.kulcsvaltozok = (pl.kulcsvaltozok || []).map(function (k) { return k.valtozo + ' (' + k.mertekegyseg + ')'; });
      } else if (key === 'sc_detail') {
        var i = Number(x.part.slice(2)), s = (pl.forgatokonyvek || [])[i] || {}, d = (parts[x.part] && parts[x.part].content) || {};
        ctx.forgatokonyv = s.kod + ' ' + s.nev; ctx.narrativa = d.narrativa;
        ctx.jelzofenyek = (d.jelzofenyek || []).map(function (j) { return j.jel; });
        ctx.kovetkezmenyek = (d.kovetkezmenyek || []).map(function (k) { return k.terulet + ': ' + k.hatas; });
        ctx.parameterek = (d.parameterek || []).map(function (p) { return p.valtozo + ': ' + p.also + ' .. ' + p.felso + ' ' + p.mertekegyseg; });
        ctx.kutatasi_kerdesek = d.kutatasi_kerdesek || [];
      } else {
        var st = (parts.stressz && parts.stressz.content) || {};
        ctx.opciok = (st.dontesi_opciok || []).map(function (o) { return o.opcio + ' (' + o.robusztussag + ')'; });
        ctx.no_regret = st.no_regret || []; ctx.osszegzes = st.osszegzes;
      }
    } catch (e) { ctx = { hiba: 'az elemzés már nem érhető el' }; }
    return { datum: String(f.ts).slice(0, 10), cel: f.target_type, promptverzio: f.prompt_ver, ertekeles: f.rating,
             cimkek: String(f.tags || ''), megjegyzes: f.comment || '', tartalom: ctx };
  });
};