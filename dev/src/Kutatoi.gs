/**
 * FMCG Eseményradar: Kutatói briefing (1.4-es kiegészítés)
 *
 * Külön szkriptfájl ugyanabban az Apps Script projektben, a Code.gs MELLETT (a Code.gs változatlan marad).
 * A fájllistában a Code.gs után kell állnia; új fájlként hozzáadva ez automatikus.
 * A fájl a Code.gs globális objektumait bővíti (ACTIONS, SCHEMA, PROMPTS, config-kulcsok, visszajelzés).
 *
 * Folyamat (a felület vezérli, lépésenként külön hívás, így egyik sem éri el a 6 perces korlátot):
 *   1. rbPlan    : a szűrt eseményekből és a kutatói profilból 3 kutatási irány, irányonként 2 téma vázlata
 *   2. rbDetail  : irányonként (párhuzamosan) a témák kidolgozása: cél, kutatási kérdések, módszertan és modellek,
 *                  szükség esetén szimuláció, változók, adatigény, várható eredmények, korlátok
 *   3. rbLit     : (opcionális) OpenAlex-irodalom irányonként, AI-válogatással
 *   4. rbData    : (opcionális) a javasolt adatforrások ellenőrzése webkereséssel
 * A már elkészült mélyfúrások kutatási változói automatikusan bekerülnek a bemenetbe (ingyenes).
 *
 * 1.5: mindenki a saját terében dolgozik (visibility_), a hallgatói hívások a saját kulccsal, a böngészőből mennek
 * (a Kód.gs callClaudeRaw_ és oaFetchAll_ függvénye intézi). Lépést csak a briefing készítője indíthat.
 */

if (typeof ACTIONS === 'undefined' || typeof PROMPTS === 'undefined' || typeof SCHEMA === 'undefined') {
  throw new Error('A Kutatoi.gs fájlnak a Code.gs után kell következnie a projekt fájllistájában.');
}

/* Az APP_VERSION a Kód.gs-ben van (1.5-től). */

SCHEMA.rbriefs = ['rb_id', 'created_at', 'created_by', 'area', 'method', 'data_access', 'topic_text', 'filter_json',
                  'event_count', 'dd_count', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms', 'content_json', 'content_json2', 'content_json3'];
SCHEMA.rb_parts = ['rp_id', 'rb_id', 'part', 'created_at', 'created_by', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
                   'content_json', 'content_json2', 'content_json3'];

CONFIG_V13.push(
  { key: 'MODEL_RBRIEF', value: 'claude-sonnet-5-5', note: 'Kutatói briefing alapértelmezett modellje' },
  { key: 'RBRIEF_USER_DAILY', value: 3, note: 'Egy felhasználói (hallgatói) fiók naponta legfeljebb ennyi új kutatói briefinget indíthat (a gazdagítás ebbe nem számít)' },
  { key: 'RB_MAX_EVENTS', value: 40, note: 'Kutatói briefing: legfeljebb ennyi esemény a bemenetben (jelentőség szerint)' },
  { key: 'RB_OA_PER_DIR', value: 3, note: 'Kutatói briefing: legfeljebb ennyi tudományos cikk kutatási irányonként' },
  { key: 'RB_OA_YEARS', value: 7, note: 'Kutatói briefing: az OpenAlex-keresés ennyi évre megy vissza' },
  { key: 'RB_DATA_MAX_SEARCH', value: 8, note: 'Kutatói briefing: webkeresések száma az adatforrás-ellenőrzésnél' }
);

var RB_AREAS = ['Ellátási lánc és logisztika', 'Fogyasztói magatartás', 'Árazás és promóció', 'Kereskedelmi stratégia és verseny',
  'Kategóriamenedzsment és saját márka', 'Fenntarthatóság és ESG', 'Digitalizáció és mesterséges intelligencia',
  'Szabályozás és szakpolitikai hatások', 'Munkaerő és bolti működés'];
var RB_METHODS = ['Kvantitatív', 'Kvalitatív', 'Vegyes módszertan', 'Szimulációs modellezés', 'Nincs preferencia'];
var RB_DATA = ['Kassza- (POS) adatok', 'Készlet- és rendelési adatok', 'Hűségprogram- és vásárlói adatok', 'Beszállítói és beszerzési adatok',
  'Árazási és promóciós adatok', 'Bolti működési és munkaerő-adatok', 'Webshop- és digitális adatok',
  'Saját kérdőíves felmérés lehetősége', 'Interjú- vagy fókuszcsoport-hozzáférés', 'Csak nyilvános adatok'];
var RB_DIRS = 3;
var RB_CELL = 48000;
var RB_DATA_TYPES = ['nyilvanos', 'regisztracio', 'fizetos', 'vallalati_belso', 'sajat_gyujtes', 'nem_talalhato'];
var RB_LIT_ROLES = ['elmeleti_keret', 'modszertani_elozmeny', 'empirikus_elozmeny', 'attekintes'];

/* =========================================================================
 * Promptok
 * ========================================================================= */

var RB_SZEREP = 'Te egy FMCG-kereskedelemre szakosodott kutatásmódszertani tanácsadó és doktori témavezető vagy. Üzleti doktori programban tanuló vállalatvezetőknek (jellemzően kereskedelmi láncok vezetőinek) segítesz kutatási irányt és témát találni a szektor friss fejleményeiből. Magyarul írsz, egy jó témavezető igényességével: konkrétan, megvalósíthatóan, az elméleti és a gyakorlati hozzájárulást egyaránt szem előtt tartva.';
var RB_NODASH = 'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.';

PROMPTS.rb_plan = {
  name: 'Kutatói briefing: irányok vázlata',
  where: 'Kutatói briefing fül, első lépés: a szűrt eseményekből és a kutató profiljából 3 kutatási irány, irányonként 2 téma vázlata. A felhasználói üzenet (kutatói profil, események, forráslista, mélyfúrások változói) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system', text: RB_SZEREP },
    { id: 'feladat', label: 'Feladat', role: 'system',
      text: 'Feladat: a megadott eseményekből és a kutató profiljából javasolj 3, egymástól jól elkülönülő kutatási irányt, irányonként 2 konkrét kutatási témát. Ez vázlat: a témákat egy következő lépés dolgozza ki részletesen, ezért itt csak a témák munkacímét és célját add meg.' },
    { id: 'szabalyok', label: 'Szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Az irányokat a fejlemények indokolják: mindegyiknél add meg, mely események teszik időszerűvé (a forráslista sorszámaival). Az eseményekről saját tudásból nem adhatsz hozzá tényt, dátumot vagy számot.',
        '2. Az irányok igazodjanak a kutató területéhez, doktori témájához és módszertani preferenciájához. Ha megadta a doktori témáját, legalább két irány ehhez közvetlenül kapcsolódjon.',
        '3. Vedd figyelembe a hozzáférhető adatait: azok a témák az előnyösek, amelyek ezekre építve reálisan, 2-3 év alatt kutathatók. Vállalati adatnál gondolj az adatvédelmi és üzleti titok jellegű korlátokra is.',
        '4. A témák legyenek tudományosan érdekesek (hatást, mechanizmust, döntési folyamatot vagy összefüggést vizsgáljanak), ne pusztán vállalati tanácsadási feladatok.',
        '5. Ha a melyfurasi_valtozok lista nem üres, a korábbi mélyfúrások változójavaslatait használd ötletforrásként.',
        '6. ' + RB_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
      text: [
        'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"cim": string (a briefing címe), "kutatoi_osszefoglalo": string (4-6 mondat: mit mutat a fejleménykép kutatási szempontból, hol vannak időszerű kutatási rések), "iranyok": [{"nev": string, "indoklas": string (2-3 mondat), "forrasok": [szám], "temak": [{"cim": string (munkacím), "cel": string (1-2 mondat)}] (pontosan 2)}] (pontosan 3), "forraskritika": string (1-2 mondat: mennyire szilárd az eseménybázis, mi hiányzik belőle)}'
      ].join('\n') }
  ]
};

PROMPTS.rb_detail = {
  name: 'Kutatói briefing: témák kidolgozása',
  where: 'Kutatói briefing fül, második lépés: irányonként külön hívás (párhuzamosan). Az irány két témáját doktori kutatási tervvázlat szintjén dolgozza ki. A felhasználói üzenet (profil, az irány, a többi irány neve, események, forráslista, mélyfúrások változói) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system', text: RB_SZEREP },
    { id: 'feladat', label: 'Feladat', role: 'system',
      text: 'Feladat: egy már kijelölt kutatási irány két témáját dolgozod ki doktori kutatási tervvázlat szintjén: cél, kutatási kérdések, módszertan és modellek, szükség esetén szimuláció, változók, adatigény, várható eredmények, korlátok és megvalósíthatóság.' },
    { id: 'szabalyok', label: 'Szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Témánként 2-3 konkrét, empirikusan megválaszolható, egymásra épülő kutatási kérdés. Hipotéziseket ne írj.',
        '2. A módszertannál nevezd meg a kutatási designt (például panel-ökonometria, eseményvizsgálat, különbségek különbsége, exogén változókat használó előrejelző modell, strukturális egyenletek modellje, kvalitatív esettanulmány, Delphi, Q-módszer, kísérlet vagy conjoint-elemzés), az adatgyűjtés és az elemzés módját. Igazodj a kutató módszertani preferenciájához.',
        '3. A szimulacio mezőt csak akkor töltsd ki, ha a témához valóban illik szimulációs modell (ágensalapú, rendszerdinamikai, diszkrét eseményes vagy Monte Carlo szimuláció, digitális iker). Ilyenkor írd le, mit modellezne, milyen forgatókönyveket futtatna, és miben segíthet az AI a modell felépítésében vagy paraméterezésében. Ha nem illik, a mező legyen üres.',
        '4. A változóknál add meg a mérés módját (mértékegység, gyakoriság, szint) és egy reális adatforrást. Ahol használhatók, nevezd meg a kutató megjelölt vállalati adatait. Ha nem vagy biztos egy nyilvános adatsor elérhetőségében, írd mellé: ellenőrizendő.',
        '5. A várható eredményeknél külön az elméleti hozzájárulást (mit tesz hozzá a szakirodalomhoz) és a gyakorlati hasznot (mit kezdhet vele egy kereskedelmi vállalat vagy a szakpolitika). Konkrét számszerű eredményt ne ígérj.',
        '6. Az eseményekre csak a forráslista sorszámával hivatkozz; róluk tényt vagy számot saját tudásból ne adj hozzá. Általános módszertani és elméleti tudást használhatsz.',
        '7. A két téma ne fedje egymást, és ne ismételje a többi irány témáit. A vázlat munkacímén és célján pontosíthatsz, ha a kidolgozás ezt indokolja.',
        '8. ' + RB_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja, a felület ezt jeleníti meg.',
      text: [
        'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"temak": [{"cim": string, "cel": string (1-2 mondat), "kutatasi_kerdesek": [string] (2-3), "modszertan": string (3-4 mondat: design, adatgyűjtés, elemzés), "modellek": [string] (1-3 konkrét módszer vagy modell neve), "szimulacio": string (üres, ha nem illik), "valtozok": [{"valtozo": string, "szerep": "fuggo"|"fuggetlen"|"moderalo"|"kontroll"|"esemeny_dummy", "meres": string, "adatforras": string}] (3-5), "adatigeny": string (1-2 mondat, a kutató saját adataival együtt), "varhato_eredmenyek": {"elmeleti": string, "gyakorlati": string}, "korlatok": string (1-2 mondat), "megvalosithatosag": "magas"|"kozepes"|"alacsony", "forrasok": [szám], "openalex_kifejezesek": [string] (2 rövid, 2-5 szavas angol keresőkifejezés a szakirodalomhoz)}] (pontosan 2)}'
      ].join('\n') }
  ]
};

PROMPTS.rb_lit = {
  name: 'Kutatói briefing: szakirodalom',
  where: 'Kutatói briefing, forrásgazdagítás: a témák angol keresőkifejezéseivel OpenAlex-jelölteket kér le, és irányonként válogat belőlük. A felhasználói üzenet (az irányok és témák, a jelöltek metaadatai és absztraktjai) a kódból jön.',
  vars: { perDir: 'legfeljebb ennyi cikk irányonként (config: RB_OA_PER_DIR)' },
  sample: { perDir: '3' },
  parts: [
    { id: 'szerep', label: 'Szerep és közönség', role: 'system',
      text: 'Te egy FMCG-kereskedelemre szakosodott kutatási elemző vagy. Üzleti doktori kutatást kezdő vállalatvezetőknek válogatsz kiinduló szakirodalmat a kutatási irányaikhoz. Magyarul írsz.' },
    { id: 'feladat', label: 'Feladat', role: 'system', req: ['perDir'],
      text: 'Feladat: a megadott OpenAlex-jelöltek közül kutatási irányonként legfeljebb {{perDir}} olyan cikket válassz, amely érdemben segíti az irány témáinak kutatását: elméleti keretet ad, módszertani előzményt mutat, empirikus előzmény, vagy áttekintést ad a területről. Az érintőleges találatokat hagyd ki; kevesebb, de jobb találat a cél.' },
    { id: 'szabalyok', label: 'Tartalmi szabályok', role: 'system',
      text: [
        'Kizárólag a jelöltek címéből, absztraktjából és metaadataiból dolgozz. Eredményt, számot, módszert ne találj ki. Ha nincs absztrakt, csak a cím alapján, óvatosan fogalmazz.',
        'Csak a megadott azonosítókat (id) használd. Egy cikket csak egy irányhoz rendelj.',
        'A tema mező a téma sorszáma az irányon belül (0 vagy 1), vagy -1, ha az egész irányhoz kapcsolódik.',
        RB_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
      text: 'Kizárólag egy JSON objektumot írj, kódblokk nélkül: {"valogatas":[{"id":string,"irany":szám (0-tól),"tema":szám (-1, 0 vagy 1),"cim_hu":string (a cím pontos magyar fordítása),"osszefoglalo":string (2-3 mondat: kutatási kérdés, módszer és minta, fő eredmény),"szerep":"elmeleti_keret"|"modszertani_elozmeny"|"empirikus_elozmeny"|"attekintes","kapcsolat":string (1-2 mondat: mit ad a témához)}]}' }
  ]
};

PROMPTS.rb_data = {
  name: 'Kutatói briefing: adatforrások ellenőrzése',
  where: 'Kutatói briefing, forrásgazdagítás: a témák változóinál javasolt adatforrásokat webkereséssel ellenőrzi (elérhetőség, hozzáférés, szint és gyakoriság). A felhasználói üzenet (az adatforrások és a hozzájuk tartozó változók, a kutató saját adatai) a kódból jön.',
  vars: {}, sample: {},
  parts: [
    { id: 'szerep', label: 'Szerep és közönség', role: 'system',
      text: 'Kutatási adatforrás-szakértő vagy (hivatalos statisztika, piaci adatbázisok, kereskedelmi panelek). Üzleti doktori kutatást tervező vállalatvezetőknek ellenőrzöd, hogy a kutatási terveikben javasolt adatforrások valóban elérhetők-e, és milyen feltétellel. Magyarul írsz.' },
    { id: 'feladat', label: 'Feladat és keresés', role: 'system',
      text: [
        'Feladat: a felhasználói üzenetben felsorolt adatforrásokat ellenőrizd webkereséssel. Keresd meg az adatsor vagy adatbázis hivatalos oldalát (például KSH STADAT, Eurostat, MNB, NAV, GVH, AKI PÁIR, NielsenIQ, Circana, GfK, Kantar), és állapítsd meg: elérhető-e, milyen feltétellel (nyilvános, regisztrációhoz kötött, fizetős), milyen szinten és gyakorisággal.',
        'A kutató saját vállalati adatait (amelyeket a sajat_adatok lista tartalmaz, vagy egyértelműen belső vállalati adat) ne keresd: ezeknél a tipus vallalati_belso, és a megjegyzésben röviden írd le, mire figyeljen (adatvédelem, üzleti titok, adatkezelési megállapodás). A saját kérdőíves vagy interjús adatgyűjtésnél a tipus sajat_gyujtes.',
        'Ha valamit nem találsz meg, a tipus nem_talalhato, és a megjegyzésben javasolj reális helyettesítőt (ha a keresésben találtál ilyet).'
      ].join('\n') },
    { id: 'szabalyok', label: 'Forrásszabályok', role: 'system',
      text: [
        'Csak olyan URL-t adj meg, amely ténylegesen szerepelt a keresési vagy lekérési eredmények között. Ha nincs ilyen, az url mező legyen üres.',
        'Ne találj ki elérhetőséget, árat vagy gyakoriságot: amit a keresés nem igazolt, azt a megjegyzésben jelöld bizonytalannak.',
        'A hasonló adatforrásokat (például ugyanaz a KSH-adatsor két változónál) vond össze egy tételbe.',
        RB_NODASH
      ].join('\n') },
    { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
      text: 'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül: {"adatforrasok":[{"nev":string,"valtozok":[string],"tipus":"nyilvanos"|"regisztracio"|"fizetos"|"vallalati_belso"|"sajat_gyujtes"|"nem_talalhato","url":string,"szint_gyakorisag":string (például országos, havi; ha nem ismert, üres),"megjegyzes":string (1-2 mondat)}],"osszegzes":string (2-3 mondat: mennyire támaszthatók alá adatokkal a témák, hol a legnagyobb adatkockázat)}' }
  ]
};

PROMPT_KEYS.push('rb_plan', 'rb_detail', 'rb_lit', 'rb_data');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.rbPlan = function (t, a) { return rbPlan_(t, a); };
ACTIONS.rbDetail = function (t, a) { return rbDetail_(t, a); };
ACTIONS.rbLit = function (t, a) { return rbLit_(t, a); };
ACTIONS.rbData = function (t, a) { return rbData_(t, a); };
ACTIONS.rbGet = function (t, a) { return rbGet_(t, a); };
ACTIONS.rbList = function (t, a) { return rbList_(t, a); };
ACTIONS.rbMeta = function (t) { return rbMeta_(t); };

function rbMeta_(token) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  return { areas: RB_AREAS, methods: RB_METHODS, data: RB_DATA, defaultModel: cfgVal_(ss, 'MODEL_RBRIEF', 'claude-sonnet-5-5'),
           quota: rbQuota_(ss, s) };
}

function rbQuota_(ss, s) {
  // 1.5-től mindenki a saját kulcsával fut (az admin a szerverkulccsal), ezért nincs hallgatói napi korlát.
  if (true) return { limit: null, used: 0, left: null };
  var limit = Number(cfgVal_(ss, 'RBRIEF_USER_DAILY', 3)), today = todayStr_();
  var used = readTable_(ss, 'rbriefs').filter(function (r) { return r.created_by === s.u && String(r.created_at).slice(0, 10) === today; }).length;
  return { limit: limit, used: used, left: Math.max(0, limit - used) };
}

/** Az eseményszűrés a vezetői briefinggel azonos szabályok szerint; forráslista és eseményblokkok. */
function rbEvents_(ss, f, cfg, V) {
  var days = Math.max(1, Math.min(30, Math.round(Number(f.days) || 7)));
  var topics = (f.topics && f.topics.length) ? f.topics : TOPICS.map(function (t) { return t.id; });
  var geo = GEO[f.geo] ? f.geo : 'MIND';
  var batch = batchId_(f.batch);
  var from = shiftDate_(todayStr_(), -days);
  var runMap = batchInfo_(ss).runMap;
  var events = readTable_(ss, 'events').map(parseEvent_).map(function (x) { x.batch_id = runMap[x.run_id] || x.batch_id; return x; }).filter(function (x) {
    if (x.status === 'elvetett') return false;
    if (V && !V.event(x)) return false;
    if (batch) { if (x.batch_id !== batch) return false; }
    else if (x.published < from) return false;
    if (topics.indexOf(x.topic) < 0) return false;
    if (geo === 'HU' && x.geo !== 'HU') return false;
    if (geo === 'INT' && x.geo === 'HU') return false;
    return true;
  });
  if (!events.length) throw new Error('A beállított szűrésnek egyetlen eltárolt esemény sem felel meg. Tágítsd a szűrést.');
  events.sort(function (a, b) { return b.significance - a.significance || (a.published < b.published ? 1 : -1); });
  events = events.slice(0, Number(cfg.RB_MAX_EVENTS || 40));
  var srcList = [], srcIndex = {};
  function srcId(src) {
    var k = normUrl_(src.url);
    if (srcIndex[k] === undefined) { srcIndex[k] = srcList.length + 1; srcList.push({ n: srcList.length + 1, title: src.title, url: src.url, tier: src.tier }); }
    return srcIndex[k];
  }
  var tn = {}; TOPICS.forEach(function (t) { tn[t.id] = t.name; });
  var mainSrc = {};
  var blocks = events.map(function (x) {
    var ids = [srcId({ title: x.source_name + ': ' + x.title, url: x.url, tier: x.tier })].concat(x.extra_sources.map(srcId));
    mainSrc[String(x.event_id)] = ids[0];
    return { datum: x.published, temakor: tn[x.topic] || x.topic, foldrajz: x.geo, cim: x.title, osszefoglalo: x.summary,
             miert_fontos: x.why, erintett_kor: x.segment, jelentoseg: x.significance, egyforrasu: x.single_source, forrasok: ids };
  });
  // A szűrésbe eső események már elkészült mélyfúrásainak kutatási változói (új hívás nélkül).
  var dd = {};
  readTable_(ss, 'deepdives').forEach(function (r) {
    if (r.part !== 'elemzes' || mainSrc[String(r.event_id)] === undefined) return;
    if (V && !V.item('melyfuras', r.event_id, r.created_by)) return;
    dd[String(r.event_id)] = r;
  });
  var ddVars = [];
  Object.keys(dd).forEach(function (id) {
    var c = deepContent_(dd[id]) || {};
    var v = (c.kutatasi_valtozok || []).filter(function (x) { return x && x.valtozo; }).slice(0, 5)
      .map(function (x) { return { valtozo: x.valtozo, szerep: x.szerep, meres: x.meres, adatforras: x.adatforras, kutatasi_kerdes: x.kutatasi_kerdes }; });
    if (v.length) ddVars.push({ forras: mainSrc[id], valtozok: v });
  });
  return { blocks: blocks, srcList: srcList, ddVars: ddVars, filter: { days: days, geo: geo, topics: topics, batch: batch } };
}

function rbProfile_(rb) {
  return { kutatasi_terulet: rb.area, modszertani_preferencia: rb.method,
           hozzaferheto_adatok: rb.data_access ? String(rb.data_access).split('; ') : [],
           doktori_tema_es_erdeklodes: rb.topic_text || 'nincs megadva' };
}

function rbRead_(ss, id, V) {
  var row = readTable_(ss, 'rbriefs').filter(function (r) { return String(r.rb_id) === String(id); })[0];
  if (!row || (V && !V.item('kutatoi', row.rb_id, row.created_by))) throw new Error('A kutatói briefing nem található.');
  row.content = safeJson_(String(row.content_json || '') + String(row.content_json2 || '') + String(row.content_json3 || ''), {});
  return row;
}

function rbCheckOwner_(s, rb, refresh) {
  if (rb.created_by !== s.u) throw new Error('Ezt a lépést csak a briefing készítője indíthatja (a saját kulcsával).');
}

function rbParts_(ss, id) {
  var out = {};
  readTable_(ss, 'rb_parts').forEach(function (r) {
    if (String(r.rb_id) !== String(id)) return;
    out[r.part] = { content: safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), null),
                    model: r.model, prompt_ver: r.prompt_ver, created_at: r.created_at, created_by: r.created_by,
                    cost_usd: Number(r.cost_usd || 0), ms: Number(r.ms || 0), cached: true };
  });
  return out;
}

function rbStorePart_(ss, id, part, s, meta, content) {
  var str = JSON.stringify(content);
  if (str.length > RB_CELL * 3) throw new Error('Az eredmény túl nagy a tároláshoz.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRow_(ss, 'rb_parts', { rp_id: 'K' + Date.now() + Math.floor(Math.random() * 1000), rb_id: id, part: part, created_at: nowStr_(),
      created_by: s.u, model: meta.model, prompt_ver: meta.prompt_ver, ok: true, cost_usd: meta.cost, ms: meta.ms,
      content_json: str.slice(0, RB_CELL), content_json2: str.slice(RB_CELL, RB_CELL * 2), content_json3: str.slice(RB_CELL * 2) });
  } finally {
    lock.releaseLock();
  }
  return { content: content, model: meta.model, prompt_ver: meta.prompt_ver, created_at: nowStr_(), created_by: s.u,
           cost_usd: meta.cost, ms: meta.ms, cached: false };
}

function rbRefs_(arr, max) {
  return (Array.isArray(arr) ? arr : []).map(Number).filter(function (n, i, all) { return n >= 1 && n <= max && all.indexOf(n) === i; });
}

/**
 * 1. lépés. args: {area, method, data: [string], text, filter: {days, geo, topics, batch}, model}
 */
function rbPlan_(token, a) {
  var s = requireSession_(token);
  var area = RB_AREAS.indexOf(a.area) >= 0 ? a.area : '';
  var method = RB_METHODS.indexOf(a.method) >= 0 ? a.method : 'Nincs preferencia';
  if (!area) throw new Error('Válassz kutatási területet.');
  var data = (Array.isArray(a.data) ? a.data : []).filter(function (d) { return RB_DATA.indexOf(d) >= 0; });
  var text = String(a.text || '').slice(0, 1500).trim();
  var ss = db_();
  ensureSchema_(ss);
  var q = rbQuota_(ss, s);
  if (q.limit !== null && q.left <= 0) throw new Error('Ma már ' + q.used + ' kutatói briefinget indítottál (napi keret: ' + q.limit + '). A korábbiak továbbra is megnyithatók.');
  var cfg = config_(ss);
  var ev = rbEvents_(ss, a.filter || {}, cfg, visibility_(ss, s, a.view));
  var rb = { area: area, method: method, data_access: data.join('; '), topic_text: text };
  var pr = renderPrompt_(ss, 'rb_plan', {});
  var user = JSON.stringify({ mai_datum: todayStr_(), kutato: rbProfile_(rb), idoablak_napok: ev.filter.days,
    esemenyek: ev.blocks, forraslista: ev.srcList, melyfurasi_valtozok: ev.ddVars });
  var model = pickModel_(a.model, cfg.MODEL_RBRIEF, s);
  var res = callClaude_(ss, s.u, 'kutatoi:vazlat', model, pr.system, user, 8000);
  var p = parseJsonLoose_(res.text);
  if (!p || !Array.isArray(p.iranyok) || !p.iranyok.length) {
    throw new Error('A vázlat nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var plan = {
    cim: String(p.cim || 'Kutatói briefing'), kutatoi_osszefoglalo: String(p.kutatoi_osszefoglalo || ''), forraskritika: String(p.forraskritika || ''),
    iranyok: p.iranyok.slice(0, RB_DIRS).map(function (d) {
      d = d || {};
      return { nev: String(d.nev || ''), indoklas: String(d.indoklas || ''), forrasok: rbRefs_(d.forrasok, ev.srcList.length),
               temak: (Array.isArray(d.temak) ? d.temak : []).slice(0, 2).map(function (t) { return { cim: String((t && t.cim) || ''), cel: String((t && t.cel) || '') }; }) };
    })
  };
  var id = 'K' + Date.now();
  var content = JSON.stringify({ plan: plan, sources: ev.srcList, blocks: ev.blocks, ddVars: ev.ddVars });
  var created = nowStr_();
  appendRow_(ss, 'rbriefs', { rb_id: id, created_at: created, created_by: s.u, area: area, method: method, data_access: rb.data_access,
    topic_text: text, filter_json: JSON.stringify(ev.filter), event_count: ev.blocks.length, dd_count: ev.ddVars.length, model: model,
    prompt_ver: pr.version, ok: true, cost_usd: res.cost, ms: res.ms,
    content_json: content.slice(0, RB_CELL), content_json2: content.slice(RB_CELL, RB_CELL * 2), content_json3: content.slice(RB_CELL * 2, RB_CELL * 3) });
  return { rb: rbSummary_(Object.assign({}, rb, { rb_id: id, created_at: created, created_by: s.u, filter_json: JSON.stringify(ev.filter),
    event_count: ev.blocks.length, dd_count: ev.ddVars.length, model: model, prompt_ver: pr.version, cost_usd: res.cost, ms: res.ms }),
    { plan: plan, sources: ev.srcList }), parts: {}, quota: rbQuota_(ss, s) };
}

function rbSummary_(r, content) {
  return { rb_id: r.rb_id, created_at: r.created_at, created_by: r.created_by, area: r.area, method: r.method,
           data_access: r.data_access ? String(r.data_access).split('; ') : [], topic_text: r.topic_text || '',
           filter: safeJson_(r.filter_json, {}), event_count: Number(r.event_count || 0), dd_count: Number(r.dd_count || 0),
           model: r.model, prompt_ver: r.prompt_ver, cost_usd: Number(r.cost_usd || 0), ms: Number(r.ms || 0),
           plan: content ? content.plan : null, sources: content ? content.sources : [] };
}

/**
 * 2. lépés, irányonként. args: {rb_id, idx: 0..2, model, refresh}
 */
function rbDetail_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var idx = Math.round(Number(a.idx));
  var plan = rb.content.plan || {};
  var dir = (plan.iranyok || [])[idx];
  if (!dir) throw new Error('Nincs ilyen kutatási irány.');
  var part = 'irany' + idx;
  if (!a.refresh) {
    var have = rbParts_(ss, rb.rb_id)[part];
    if (have) return { part: part, result: have };
  }
  rbCheckOwner_(s, rb, a.refresh);
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'rb_detail', {});
  var src = rb.content.sources || [];
  var user = JSON.stringify({
    mai_datum: todayStr_(), kutato: rbProfile_(rb), kutatoi_osszefoglalo: plan.kutatoi_osszefoglalo,
    kidolgozando_irany: dir,
    tobbi_irany: (plan.iranyok || []).filter(function (x, i) { return i !== idx; }).map(function (x) {
      return { nev: x.nev, temak: (x.temak || []).map(function (t) { return t.cim; }) }; }),
    esemenyek: rb.content.blocks || [], forraslista: src, melyfurasi_valtozok: rb.content.ddVars || []
  });
  var model = pickModel_(a.model, rb.model || cfg.MODEL_RBRIEF, s);
  var res = callClaude_(ss, s.u, 'kutatoi:irany' + idx, model, pr.system, user, 10000);
  var p = parseJsonLoose_(res.text);
  if (!p || !Array.isArray(p.temak) || !p.temak.length) {
    throw new Error('A(z) ' + (idx + 1) + '. irány kidolgozása nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var arr = function (x, n) { return (Array.isArray(x) ? x : []).map(String).filter(String).slice(0, n); };
  var temak = p.temak.slice(0, 2).map(function (t) {
    t = t || {};
    var ve = t.varhato_eredmenyek || {};
    return {
      cim: String(t.cim || ''), cel: String(t.cel || ''), kutatasi_kerdesek: arr(t.kutatasi_kerdesek, 4),
      modszertan: String(t.modszertan || ''), modellek: arr(t.modellek, 4), szimulacio: String(t.szimulacio || '').trim(),
      valtozok: (Array.isArray(t.valtozok) ? t.valtozok : []).filter(function (v) { return v && v.valtozo; }).slice(0, 6).map(function (v) {
        return { valtozo: String(v.valtozo), szerep: String(v.szerep || ''), meres: String(v.meres || ''), adatforras: String(v.adatforras || '') }; }),
      adatigeny: String(t.adatigeny || ''),
      varhato_eredmenyek: { elmeleti: String(ve.elmeleti || ''), gyakorlati: String(ve.gyakorlati || '') },
      korlatok: String(t.korlatok || ''),
      megvalosithatosag: ['magas', 'kozepes', 'alacsony'].indexOf(t.megvalosithatosag) >= 0 ? t.megvalosithatosag : 'kozepes',
      forrasok: rbRefs_(t.forrasok, src.length), openalex_kifejezesek: arr(t.openalex_kifejezesek, 3)
    };
  });
  var out = rbStorePart_(ss, rb.rb_id, part, s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms },
    { temak: temak, _csonka: res.stop === 'max_tokens' });
  return { part: part, result: out };
}

function rbDetails_(ss, rb) {
  var parts = rbParts_(ss, rb.rb_id), dirs = (rb.content.plan || {}).iranyok || [], out = [];
  dirs.forEach(function (d, i) { out.push({ nev: d.nev, temak: parts['irany' + i] && parts['irany' + i].content ? parts['irany' + i].content.temak : null }); });
  if (!out.length || out.some(function (x) { return !x.temak; })) throw new Error('A forrásgazdagításhoz előbb minden irány kidolgozásának el kell készülnie.');
  return { parts: parts, dirs: out };
}

/**
 * 3. lépés (opcionális). args: {rb_id, model, refresh}
 */
function rbLit_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.irodalom) return { part: 'irodalom', result: det.parts.irodalom };
  rbCheckOwner_(s, rb, a.refresh);
  var cfg = config_(ss);
  var model = pickModel_(a.model, rb.model || cfg.MODEL_RBRIEF, s);
  var t0 = Date.now();
  // Irányonként legfeljebb 2 kifejezés (témánként az első).
  var queries = [];
  det.dirs.forEach(function (d, i) {
    var qs = [];
    d.temak.forEach(function (t) { if (t.openalex_kifejezesek && t.openalex_kifejezesek[0]) qs.push(t.openalex_kifejezesek[0]); });
    if (!qs.length) d.temak.forEach(function (t) { if (t.openalex_kifejezesek && t.openalex_kifejezesek[1]) qs.push(t.openalex_kifejezesek[1]); });
    qs.slice(0, 2).forEach(function (q) { queries.push({ q: q, dir: i }); });
  });
  if (!queries.length) throw new Error('A témákhoz nem készült keresőkifejezés.');
  var oaKey = oaKeyFor_();
  var today = todayStr_();
  var years = Math.max(2, Math.min(20, Number(cfg.RB_OA_YEARS || 7)));
  var sel = 'id,doi,display_name,publication_date,primary_location,authorships,cited_by_count,abstract_inverted_index,type';
  var reqs = queries.map(function (qq) {
    var filter = 'from_publication_date:' + shiftDate_(today, -365 * years) + ',to_publication_date:' + today + ',type:article|review|preprint';
    return { url: 'https://api.openalex.org/works?search=' + encodeURIComponent(qq.q) + '&filter=' + encodeURIComponent(filter) +
      '&sort=' + encodeURIComponent('relevance_score:desc') + '&per_page=8&select=' + encodeURIComponent(sel) +
      (oaKey ? '&api_key=' + encodeURIComponent(oaKey) : ''), muteHttpExceptions: true };
  });
  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};
  resps.forEach(function (r, i) {
    if (r.getResponseCode() !== 200) { errors.push(queries[i].q + ': HTTP ' + r.getResponseCode()); return; }
    (safeJson_(r.getContentText(), {}).results || []).forEach(function (w) {
      var id = String(w.id || '').replace('https://openalex.org/', '');
      if (!id || !w.display_name) return;
      if (seenId[id]) { if (seenId[id].dirs.indexOf(queries[i].dir) < 0) seenId[id].dirs.push(queries[i].dir); return; }
      var pl = w.primary_location || {};
      var doiUrl = w.doi ? (/^https?:/i.test(w.doi) ? w.doi : 'https://doi.org/' + w.doi) : '';
      var c = { id: id, url: doiUrl || pl.landing_page_url || ('https://openalex.org/' + id), title: w.display_name,
        date: String(w.publication_date || '').slice(0, 10), type: w.type, venue: (pl.source && pl.source.display_name) || '',
        authors: (w.authorships || []).map(function (x) { return x.author && x.author.display_name; }).filter(String),
        cited: w.cited_by_count || 0, abstract: invertedAbstract_(w.abstract_inverted_index).slice(0, 900), dirs: [queries[i].dir] };
      seenId[id] = c;
      cand.push(c);
    });
  });
  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());
  cand = cand.slice(0, 48);
  var perDir = Math.max(1, Math.min(6, Number(cfg.RB_OA_PER_DIR || 3)));
  var ps = renderPrompt_(ss, 'rb_lit', { perDir: String(perDir) });
  var picks = [], cost = 0;
  if (cand.length) {
    var user = JSON.stringify({
      kutato: rbProfile_(rb),
      iranyok: det.dirs.map(function (d, i) { return { irany: i, nev: d.nev, temak: d.temak.map(function (t, j) { return { tema: j, cim: t.cim, cel: t.cel, modellek: t.modellek }; }) }; }),
      jeloltek: cand.map(function (c) { return { id: c.id, keresett_iranyhoz: c.dirs, cim: c.title, datum: c.date, tipus: c.type, folyoirat: c.venue,
        szerzok: c.authors.slice(0, 4), hivatkozasok: c.cited, absztrakt: c.abstract || 'nincs' }; })
    });
    var res = callClaude_(ss, s.u, 'kutatoi:irodalom', model, ps.system, user, 8000);
    cost += res.cost;
    var parsed = parseJsonLoose_(res.text);
    if (!parsed) throw new Error('A szakirodalom válogatása nem a várt szerkezetben érkezett. Próbáld újra.');
    var byId = {}; cand.forEach(function (c) { byId[c.id] = c; });
    var taken = {}, perCount = {};
    (parsed.valogatas || []).forEach(function (p) {
      if (!p || !byId[p.id] || taken[p.id]) return;
      var d = Math.round(Number(p.irany));
      if (!(d >= 0 && d < det.dirs.length)) return;
      perCount[d] = (perCount[d] || 0) + 1;
      if (perCount[d] > perDir) return;
      taken[p.id] = true;
      var c = byId[p.id];
      var au = c.authors.length ? c.authors[0].split(' ').slice(-1)[0] + (c.authors.length > 1 ? ' et al.' : '') : 'Szerző nélkül';
      var tm = Math.round(Number(p.tema));
      picks.push({ id: c.id, irany: d, tema: (tm === 0 || tm === 1) ? tm : -1, url: c.url, openalex: 'https://openalex.org/' + c.id,
        eredeti_cim: c.title, cim_hu: String(p.cim_hu || c.title), hivatkozas: au + ' (' + c.date.slice(0, 4) + ')' + (c.venue ? ', ' + c.venue : ''),
        hivatkozasok: c.cited, absztrakt: !!c.abstract, osszefoglalo: String(p.osszefoglalo || ''),
        szerep: RB_LIT_ROLES.indexOf(p.szerep) >= 0 ? p.szerep : 'empirikus_elozmeny', kapcsolat: String(p.kapcsolat || '') });
    });
  }
  var out = rbStorePart_(ss, rb.rb_id, 'irodalom', s, { model: model, prompt_ver: ps.version, cost: Math.round(cost * 1e5) / 1e5, ms: Date.now() - t0 },
    { kifejezesek: queries.map(function (x) { return x.q; }), jeloltek: cand.length, hibas_lekerdezes: errors.length, valogatas: picks });
  return { part: 'irodalom', result: out };
}

/**
 * 4. lépés (opcionális). args: {rb_id, model, refresh}
 */
function rbData_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.adat) return { part: 'adat', result: det.parts.adat };
  rbCheckOwner_(s, rb, a.refresh);
  var cfg = config_(ss);
  var model = pickModel_(a.model, rb.model || cfg.MODEL_RBRIEF, s);
  var srcMap = {}, list = [];
  det.dirs.forEach(function (d) {
    d.temak.forEach(function (t) {
      (t.valtozok || []).forEach(function (v) {
        var k = String(v.adatforras || '').trim();
        if (!k) return;
        var key = k.toLowerCase();
        if (!srcMap[key]) { srcMap[key] = { adatforras: k, valtozok: [] }; list.push(srcMap[key]); }
        if (srcMap[key].valtozok.indexOf(v.valtozo) < 0) srcMap[key].valtozok.push(v.valtozo);
      });
    });
  });
  if (!list.length) throw new Error('A témákban nincs ellenőrizhető adatforrás.');
  var pr = renderPrompt_(ss, 'rb_data', {});
  var user = JSON.stringify({ mai_datum: todayStr_(), sajat_adatok: rbProfile_(rb).hozzaferheto_adatok, ellenorizendo_adatforrasok: list.slice(0, 30) });
  var res = callClaudeRaw_(ss, s.u, 'kutatoi:adatforras', {
    model: model, max_tokens: 10000, system: pr.system, messages: [{ role: 'user', content: user }],
    tools: [
      { type: 'web_search_20250305', name: 'web_search', max_uses: Number(cfg.RB_DATA_MAX_SEARCH || 8) },
      { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 2, max_content_tokens: 5000 }
    ]
  });
  var c = parseJsonLoose_(res.text);
  if (!c || !Array.isArray(c.adatforrasok)) throw new Error('Az adatforrás-ellenőrzés nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  var tu = toolUrls_(res.body), dropped = 0;
  var items = c.adatforrasok.filter(function (x) { return x && x.nev; }).slice(0, 30).map(function (x) {
    var url = String(x.url || '');
    if (url && !tu.seen[normUrl_(url)]) { url = ''; dropped++; }
    return { nev: String(x.nev), valtozok: (Array.isArray(x.valtozok) ? x.valtozok : []).map(String).slice(0, 8),
             tipus: RB_DATA_TYPES.indexOf(x.tipus) >= 0 ? x.tipus : 'nem_talalhato', url: url,
             szint_gyakorisag: String(x.szint_gyakorisag || ''), megjegyzes: String(x.megjegyzes || '') };
  });
  var out = rbStorePart_(ss, rb.rb_id, 'adat', s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms },
    { adatforrasok: items, osszegzes: String(c.osszegzes || ''), _kiszurt_url: dropped, _csonka: res.stop === 'max_tokens' });
  return { part: 'adat', result: out };
}

/** args: {rb_id}. A briefing és minden kész része. Nem hív modellt. */
function rbGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var out = rbSummary_(rb, rb.content);
  out.shared = s.r !== 'admin' && rb.created_by !== s.u;
  return { rb: out, parts: rbParts_(ss, rb.rb_id), quota: rbQuota_(ss, s) };
}

function rbList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, (a || {}).view);
  var done = {};
  readTable_(ss, 'rb_parts').forEach(function (r) { (done[r.rb_id] = done[r.rb_id] || {})[r.part] = true; });
  return readTable_(ss, 'rbriefs').filter(function (r) { return V.item('kutatoi', r.rb_id, r.created_by); }).slice(-30).reverse().map(function (r) {
    var c = safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), {});
    var x = rbSummary_(r, null);
    x.cim = (c.plan && c.plan.cim) || '';
    x.parts = done[r.rb_id] || {};
    x.shared = s.r !== 'admin' && r.created_by !== s.u;
    return x;
  });
}

/* =========================================================================
 * Visszajelzés: a Code.gs függvényeinek bővítése
 * ========================================================================= */

FEEDBACK_TYPES.push('kutatoi');

var rbOrigFeedbackTarget_ = feedbackTarget_;
feedbackTarget_ = function (ss, type, id) {
  if (type !== 'kutatoi') return rbOrigFeedbackTarget_(ss, type, id);
  var rb = rbRead_(ss, id);
  var p = rbParts_(ss, id).irany0;
  return { key: p ? 'rb_detail' : 'rb_plan', ver: p ? p.prompt_ver : rb.prompt_ver };
};

var rbOrigTargetLabels_ = targetLabels_;
targetLabels_ = function (ss) {
  var out = rbOrigTargetLabels_(ss);
  readTable_(ss, 'rbriefs').forEach(function (r) { out['kutatoi:' + r.rb_id] = r.area + ' (' + String(r.created_at).slice(0, 16) + ')'; });
  return out;
};

var rbOrigFeedbackDigest_ = feedbackDigest_;
feedbackDigest_ = function (ss, key, limit) {
  var base = rbOrigFeedbackDigest_(ss, key, limit);
  if (['rb_plan', 'rb_detail', 'rb_lit', 'rb_data'].indexOf(key) < 0) return base;
  var fb = readTable_(ss, 'feedback').filter(function (f) { return f.prompt_key === key && f.target_type === 'kutatoi'; })
    .sort(function (a, b) { return String(a.ts) < String(b.ts) ? 1 : -1; }).slice(0, limit);
  return fb.map(function (f) {
    var ctx = {};
    try {
      var rb = rbRead_(ss, f.target_id), parts = rbParts_(ss, f.target_id), plan = rb.content.plan || {};
      ctx = { terulet: rb.area, modszer: rb.method, cim: plan.cim, osszefoglalo: plan.kutatoi_osszefoglalo,
        iranyok: (plan.iranyok || []).map(function (d, i) {
          var det = parts['irany' + i] && parts['irany' + i].content;
          return { nev: d.nev, temak: (det ? det.temak : d.temak || []).map(function (t) { return t.cim + (t.modellek ? ' [' + t.modellek.join(', ') + ']' : ''); }) };
        }) };
    } catch (e) { ctx = { hiba: 'a briefing már nem érhető el' }; }
    return { datum: String(f.ts).slice(0, 10), cel: f.target_type, promptverzio: f.prompt_ver, ertekeles: f.rating,
             cimkek: String(f.tags || ''), megjegyzes: f.comment || '', tartalom: ctx };
  });
};