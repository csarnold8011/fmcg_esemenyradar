/**
 * FMCG Eseményradar: Apps Script háttér (API) a GitHub Pages felülethez
 * Verzió: 1.3 (2026-11-30)
 *
 * Felépítés:
 *  - Felület: GitHub Pages (index.html), ez a szkript csak JSON-t szolgál ki (doPost).
 *  - Adatbázis: Google Sheets (FMCG_Radar_DB) az FMCG_Radar Drive-mappában, első beállításkor jön létre.
 *  - Titkok: Script Properties (ANTHROPIC_API_KEY, OPENALEX_API_KEY, DB_ID). A böngésző soha nem kapja meg.
 *  - Belépés: saját felhasználói tábla, sózott és iterált SHA-256 jelszóhash, munkamenet-token CacheService-ben.
 *  - A "_" végű függvények privátak, a felületről csak az ACTIONS listában szereplők hívhatók.
 *
 * 1.2 újdonságai:
 *  - Admin napló (gyűjtések, API-hívások, visszajelzések): szerveroldali lapozás, rendezés, szűrés.
 *  - Promptok: a promptok részekre bontva a prompts lapon, verziózva, helyben szerkeszthetők.
 *  - Visszajelzés eseményre, gyűjtési futásra, gyűjtési körre és briefingre (feedback lap).
 *  - Tanult irányelvek: a visszajelzésekből modell készít javaslatot, az admin hagyja jóvá.
 *
 * 1.3 újdonságai:
 *  - Mélyfúrás egy kiválasztott eseményre (deepdives lap): magyar kivonat vagy teljes fordítás,
 *    kapcsolódó webes források, idővonal, szereplők, kulcsszámok, kutatási változók, rokon események,
 *    tudományos cikkek (OpenAlex). Három új, szerkeszthető prompt; visszajelzés a fordításra és a mélyfúrásra.
 *  - Hallgatói napi korlát a mélyfúrásra (config: DEEPDIVE_USER_DAILY); a kész mélyfúrás újranyitása ingyenes.
 *  - Egysoros hozzáfűzés appendRow-val (párhuzamos hívásoknál nem írják felül egymást a naplósorok).
 *
 * 1.4: Kutatói briefing (külön fájl: Kutatoi.gs).
 *
 * 1.5 újdonságai (saját kulcs és saját tér):
 *  - A felhasználói (hallgatói) fiók minden AI-hívást a SAJÁT kulcsával indít, a böngészőjéből. A kulcs ki sem lép
 *    a böngészőből: a szerver összeállítja a kérést, a böngésző közvetlenül az Anthropic (és az OpenAlex) API-t hívja,
 *    a nyers választ visszaküldi, a szerver feldolgozza és tárolja (lásd: callClaudeRaw_, oaFetchAll_, doPost).
 *  - A szerveren tárolt (admin) kulcsot csak admin munkamenet használhatja. Hallgatói munkamenetben a szerver
 *    semmilyen kulccsal nem hív külső API-t.
 *  - Saját tér: mindenki a saját indításait látja (események, gyűjtési körök, briefingek, mélyfúrások, kutatói briefingek).
 *    Az admin nézetválasztóval dönti el, kinek a tételeit látja; a saját kész eredményeit megoszthatja hallgatókkal
 *    (shares lap). Hallgató nem oszthat meg.
 *
 * Telepítés: Telepítés > Telepítések kezelése > ceruza > Új verzió (így az /exec cím nem változik).
 */

var DB_NAME = 'FMCG_Radar_DB';
var FOLDER_NAME = 'FMCG_Radar';
var SESSION_TTL_SEC = 21600;
var HASH_ROUNDS = 500;
var APP_VERSION = '1.5';
var ROLES = ['admin', 'felhasznalo'];

var SCHEMA = {
  users: ['username', 'display_name', 'role', 'salt', 'pw_hash', 'active', 'created_at', 'server_key', 'daily_usd'],
  config: ['key', 'value', 'note'],
  events: ['event_id', 'url', 'source_name', 'tier', 'published', 'topic', 'geo', 'title_hu', 'summary_hu',
           'why_hu', 'segment_hu', 'direction', 'significance', 'spillover_hu', 'extra_sources_json',
           'single_source', 'fulltext_ok', 'status', 'run_id', 'collected_by', 'collected_at', 'batch_id', 'owner'],
  runs: ['run_id', 'started_at', 'user', 'topic', 'days', 'geo', 'focus', 'added', 'rejected', 'cost_usd', 'ms', 'note', 'batch_id',
         'prompt_ver'],
  briefs: ['brief_id', 'created_at', 'created_by', 'role', 'company', 'profile_text', 'filter_json',
           'event_count', 'model', 'content_json', 'ok', 'prompt_ver'],
  api_calls: ['ts', 'user', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error', 'key'],
  shares: ['share_id', 'ts', 'by', 'item_type', 'item_id', 'to_user', 'active'],
  prompts: ['prompt_key', 'version', 'kind', 'parts_json', 'learned', 'learned_on', 'learned_at', 'active', 'created_at', 'created_by', 'note'],
  feedback: ['feedback_id', 'ts', 'user', 'target_type', 'target_id', 'prompt_key', 'prompt_ver', 'rating', 'tags', 'comment'],
  proposals: ['proposal_id', 'created_at', 'created_by', 'prompt_key', 'base_version', 'model', 'feedback_count',
              'learned', 'detail_json', 'status', 'decided_at', 'decided_by', 'cost_usd'],
  deepdives: ['dd_id', 'event_id', 'part', 'created_at', 'created_by', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
              'content_json', 'content_json2', 'content_json3']
};

/** Témakörök: a keresés iránytűje. A scope a modellnek szól. */
var TOPICS = [
  { id: 'T1', name: 'Szabályozás és szakpolitika',
    scope: 'árszabályozás, árrés- és akciós szabályok, kereskedelmet érintő adók, EPR és csomagolási szabályok, élelmiszerbiztonság, munkaügyi és nyitvatartási szabályok, uniós kereskedelmi és fogyasztóvédelmi szabályozás, versenyhatósági döntések' },
  { id: 'T2', name: 'Piaci események és versenytársi lépések',
    scope: 'kereskedelmi láncok bejelentései, terjeszkedés, üzletnyitás és bezárás, felvásárlás, árverseny, akciós stratégiák, saját márka, beszállítói tárgyalások és listázási viták, forgalmi és piaci részesedési adatok' },
  { id: 'T3', name: 'Ellátási lánc és nyersanyagárak',
    scope: 'mezőgazdasági és élelmiszer-alapanyagárak, energia- és szállítási költségek, ellátási zavarok, termésbecslések, állategészségügyi járványok, logisztika, készlethiány, beszerzési piacok' },
  { id: 'T4', name: 'Technológia és digitalizáció',
    scope: 'mesterséges intelligencia a kereskedelemben, kereslet-előrejelzés, önkiszolgáló és okos kassza, elektronikus polccímke, retail media, e-kereskedelem és házhozszállítás, automatizált raktár, adatvezérelt árazás' },
  { id: 'T5', name: 'Fogyasztói trendek',
    scope: 'fogyasztói bizalom, vásárlási szokások, infláció és reálbérek hatása, kiskereskedelmi forgalmi adatok, egészség- és prémiumtrendek, saját márka elfogadottsága, csatornaváltás' },
  { id: 'T6', name: 'Fenntarthatóság',
    scope: 'élelmiszer-pazarlás, csomagolás és újrahasznosítás, betétdíj, zöld állítások, kibocsátáscsökkentés az ellátási láncban, ESG-jelentéstétel, fenntartható beszerzés' },
  { id: 'T7', name: 'Kutatási eredmények',
    scope: 'friss tudományos és szakmai kutatások, elemzői és tanácsadói jelentések, piackutatások az FMCG-kereskedelemről, a fogyasztói magatartásról, az árképzésről és az ellátási láncokról' }
];

/** Választható modellek. A felület ebből építi a legördülő listákat. */
var MODELS = [
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', tag: 'gyors, olcsó', adminOnly: false,
    help: 'Gyors és nagyon olcsó (a Sonnet árának nagyjából huszada). Próbafuttatásra, sok egyszerű tételre, előszűrésre indokolt. Az árnyalt értelmezésben, a forráskritikában és a releváns találatok kiválogatásában gyengébb.' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', tag: 'ajánlott', adminOnly: false,
    help: 'Kiegyensúlyozott minőség, sebesség és költség. A rendszeres gyűjtéshez és a briefingekhez ez az alapértelmezés.' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5', tag: 'legerősebb', adminOnly: true,
    help: 'A legerősebb elemzőképesség, lassabb, és nagyjából kétszer annyiba kerül, mint a Sonnet. Akkor indokolt, ha az eredmény súlya nagy: vezetőségi briefing, sok vagy ellentmondásos forrás mérlegelése, kutatási cikkek szigorú válogatása.' }
];

/** A kért modell ellenőrzése; ha nincs megadva, a config alapértéke. */
function pickModel_(requested, fallback, sess) {
  var id = requested || fallback || 'claude-sonnet-5-5';
  var m = MODELS.filter(function (x) { return x.id === id; })[0];
  if (!m) throw new Error('Ismeretlen modell: ' + id);
  if (m.adminOnly && sess.r !== 'admin' && !delegated_()) throw new Error('A(z) ' + m.name + ' modellt csak admin vagy saját API-kulccsal lehet választani.');
  return m.id;
}

var GEO = {
  HU: 'kizárólag magyarországi fejlemények, elsősorban magyar nyelvű forrásokból',
  INT: 'kizárólag nemzetközi (európai uniós és más külföldi) fejlemények, angol és szükség esetén német nyelvű forrásokból',
  MIND: 'magyarországi és nemzetközi fejlemények vegyesen, nagyjából fele-fele arányban, magyar, angol és szükség esetén német nyelvű forrásokból'
};

/* =========================================================================
 * Promptok: gyári alapértékek, részekre bontva
 * A {{név}} jelölések futáskor helyettesítődnek. A "cond" rész csak akkor kerül a promptba,
 * ha a megnevezett érték nem üres. A "locked" rész csak külön feloldással szerkeszthető.
 * A tanult irányelvek az "output" jelölésű rész elé kerülnek.
 * ========================================================================= */

var PROMPTS = {
  gather: {
    name: 'Webes eseménygyűjtés',
    where: 'Eseményradar, Új gyűjtés: témakörönként egy hívás, webkereséssel és teljes szöveges lekéréssel. A felhasználói üzenet (mai dátum, időablak, témakör és köre, fókusz, már ismert események címei) a kódból jön.',
    vars: { maxEvents: 'legfeljebb ennyi új esemény témakörönként (config: GATHER_MAX_EVENTS)', focus: 'a gyűjtésnél megadott szűkítő fókusz', geo: 'a választott földrajzi kör leírása' },
    sample: { maxEvents: '5', focus: 'vegán termékek', geo: GEO.MIND },
    parts: [
      { id: 'szerep', label: 'Szerep és közönség', role: 'system',
        text: 'Te egy FMCG-kereskedelemre szakosodott elemző hírszerkesztő vagy. Magyar kereskedelmi vállalatok (nemzetközi és hazai kiskereskedelmi láncok, kereskedelmi hálózatok, nagykereskedők, beszállítók) vezetőinek dolgozol, magyarul írsz.' },
      { id: 'feladat', label: 'Feladat', role: 'system', req: ['maxEvents'],
        text: 'Feladat: keress legfeljebb {{maxEvents}} olyan fejleményt (esemény, döntés, bejelentés, adatközlés, elemzés vagy kutatási eredmény), amely a megadott időablakban jelent meg, a megadott témakörbe tartozik, és érdemben érinti az FMCG-szektort.' },
      { id: 'fokusz', label: 'Fókuszszabályok', role: 'system', cond: 'focus', req: ['focus'],
        help: 'Csak akkor kerül a promptba, ha a gyűjtésnél van szűkítő fókusz.',
        text: [
          'KÖTELEZŐ SZŰKÍTÉS: a felhasználó ezt a fókuszt adta meg: "{{focus}}". Csak olyan fejleményt vehetsz fel, amely KÖZVETLENÜL erről a fókuszról szól, a megadott témakörön belül. Az általános, a fókuszt nem érintő témaköri híreket hagyd ki, akkor is, ha fontosak.',
          'A webes kereséseidben mindig szerepeljen a fókusz (magyarul és angolul is, a szinonimáival együtt), a témakörre jellemző kifejezésekkel kombinálva.',
          'Minden felvett fejleménynél a fokusz_kapcsolat mezőben egy mondatban írd le, pontosan hogyan kapcsolódik a fókuszhoz. Ha ezt nem tudod konkrétan megírni, a fejleményt ne vedd fel.',
          'Ha a fókuszhoz az időablakban nincs érdemi fejlemény ebben a témakörben, adj vissza üres listát. Az üres lista jobb, mint egy nem idevágó találat.'
        ].join('\n') },
      { id: 'szabalyok', label: 'Forrás- és tartalmi szabályok', role: 'system', req: ['geo'],
        text: [
          'Földrajzi kör: {{geo}}.',
          'Előnyben részesítsd a hivatalos forrásokat (kormányzati oldalak, Magyar Közlöny, uniós intézmények, KSH, Eurostat, jegybankok, versenyhatóságok), majd a kereskedelmi szaksajtót, elemzőket és kutatóintézeteket, végül az általános sajtót.',
          'A legfontosabb cikkeket a web_fetch eszközzel kérd le teljes szövegben. Kizárólag abból dolgozz, ami a keresési vagy lekérési eredményekben szerepel. Saját tudásból ne adj hozzá tényt, dátumot vagy számot.',
          'Csak olyan URL-t adj meg, amely ténylegesen szerepelt a keresési vagy lekérési eredmények között. Ha ugyanarról az eseményről több forrás is ír, a legjobbat add meg fő forrásként, a többit a tovabbi_forrasok mezőben.',
          'Az időablakon kívül megjelent anyagot ne vedd fel. A dátum a fejlemény megjelenésének napja legyen.',
          'A már ismert eseményeket (a listában szereplő címek) ne vedd fel újra, akkor sem, ha más forrás írja.',
          'Nem magyarországi fejleménynél a begyuruzes mezőben röviden értékeld, várható-e, és hogyan, hatása a magyar piacon. Magyar fejleménynél ez a mező legyen üres.',
          'A jelentoseg skála: 5 = az egész szektort érintő, azonnali döntést igénylő fejlemény; 3 = egy szegmenst vagy szereplőcsoportot érint; 1 = háttérinformáció.',
          'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.',
          'Ha nincs érdemi új fejlemény, adj vissza üres listát.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A háttér ezt a JSON-szerkezetet dolgozza fel. Ha a mezőnevek megváltoznak, a gyűjtés eredménye elvész.',
        text: [
          'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
          '{"esemenyek":[{"url":string,"forras_nev":string,"datum":"ÉÉÉÉ-HH-NN","szint":"A"|"B"|"C","foldrajz":"HU"|"EU"|"NEMZETKOZI","cim":string,"osszefoglalo":string (2-3 mondat),"miert_fontos":string (1-2 mondat, az FMCG-kereskedelem szempontjából),"erintett_kor":string (érintett termékkör, szegmens vagy szereplők, röviden),"hatas_irany":"kedvezo"|"kedvezotlen"|"vegyes"|"bizonytalan","jelentoseg":1-5,"begyuruzes":string,"fokusz_kapcsolat":string (csak ha van fókusz, különben üres),"tovabbi_forrasok":[{"url":string,"forras_nev":string,"szint":"A"|"B"|"C"}]}]}',
          'Forrásszint: A = hivatalos, B = szakmai elemző vagy szaksajtó, C = általános sajtó.'
        ].join('\n') }
    ]
  },
  oa_queries: {
    name: 'OpenAlex: keresőkifejezések',
    where: 'Tudományos cikkek gyűjtése, első lépés: csak szűkítő fókusz esetén fut (Haiku), a fókuszból angol keresőkifejezéseket készít.',
    vars: { focus: 'a gyűjtésnél megadott szűkítő fókusz' },
    sample: { focus: 'vegán termékek' },
    parts: [
      { id: 'szerep', label: 'Szerep', role: 'system',
        text: 'Tudományos adatbázisban (OpenAlex) keresel.' },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A háttér a lekerdezesek listát olvassa ki.',
        text: 'Kizárólag egy JSON objektumot írj: {"lekerdezesek":[string]}.' },
      { id: 'utasitas', label: 'Utasítás (felhasználói üzenet)', role: 'user', req: ['focus'],
        text: 'Adj 4 rövid (2-5 szavas) angol nyelvű keresőkifejezést, amelyek a következő fókuszt kombinálják a kiskereskedelem, az FMCG, az élelmiszer-kereskedelem vagy a fogyasztói magatartás kontextusával. Fókusz: {{focus}}' }
    ]
  },
  oa_select: {
    name: 'OpenAlex: cikkek válogatása',
    where: 'Tudományos cikkek gyűjtése, második lépés: az OpenAlex-jelöltekből válogat, és magyar összefoglalót ír. A felhasználói üzenet (időablak, fókusz, jelöltek metaadatai és absztraktjai) a kódból jön.',
    vars: { maxPick: 'legfeljebb ennyi cikk (config: OPENALEX_MAX_PICK)', focus: 'a gyűjtésnél megadott szűkítő fókusz' },
    sample: { maxPick: '6', focus: 'vegán termékek' },
    parts: [
      { id: 'szerep', label: 'Szerep és közönség', role: 'system',
        text: 'Te egy FMCG-kereskedelemre szakosodott kutatási elemző vagy. Magyar kereskedelmi vállalatok vezetőinek, akik egyben üzleti doktori kutatást is folytatnak, válogatsz friss tudományos irodalmat. Magyarul írsz.' },
      { id: 'feladat', label: 'Feladat', role: 'system', req: ['maxPick'],
        text: 'Feladat: a megadott OpenAlex-jelöltek közül válaszd ki legfeljebb {{maxPick}} olyat, amely érdemben releváns az FMCG-kereskedelem gyakorlata vagy kutatása szempontjából. A gyenge, csak érintőleges kapcsolatú cikkeket hagyd ki; kevesebb, de jobb találat a cél.' },
      { id: 'fokusz', label: 'Fókuszszabály', role: 'system', cond: 'focus', req: ['focus'],
        help: 'Csak akkor kerül a promptba, ha a gyűjtésnél van szűkítő fókusz.',
        text: 'KÖTELEZŐ SZŰKÍTÉS: csak olyan cikket válassz, amely közvetlenül erről szól: "{{focus}}". A fokusz_kapcsolat mezőben egy mondatban írd le a kapcsolatot; ha ezt nem tudod konkrétan megírni, ne válaszd ki.' },
      { id: 'szabalyok', label: 'Tartalmi szabályok', role: 'system',
        text: [
          'Kizárólag a jelöltek címéből, absztraktjából és metaadataiból dolgozz. Eredményt, számot, módszert ne találj ki. Ha nincs absztrakt, csak a cím alapján, óvatosan fogalmazz, és a jelentőség legfeljebb 2 legyen.',
          'Csak a megadott azonosítókat (id) használd.',
          'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
        text: 'Kizárólag egy JSON objektumot írj, kódblokk nélkül: {"valogatas":[{"id":string,"cim_hu":string (a cím pontos magyar fordítása),"osszefoglalo":string (2-3 mondat: kutatási kérdés, módszer és minta, fő eredmény),"miert_fontos":string (1-2 mondat: gyakorlati és kutatási relevancia),"erintett_kor":string,"jelentoseg":1-5,"fokusz_kapcsolat":string}]}' }
    ]
  },
  brief: {
    name: 'Vezetői briefing',
    where: 'Vezetői briefing fül: az eltárolt eseményekből, szerepkörre és cégtípusra szabva. A felhasználói üzenet (vezető profilja, időablak, események, forráslista) a kódból jön.',
    vars: {},
    sample: {},
    parts: [
      { id: 'szerep', label: 'Szerep és minőségi elvárás', role: 'system',
        text: [
          'Te egy FMCG-kereskedelemre szakosodott vezető elemző vagy. Belső, döntéshozói körnek szóló briefinget írsz magyarul, egy konkrét vezetőnek.',
          'A szöveg igényessége egy jó gazdasági szaklapé legyen: érvelő, összefüggéseket feltáró, pontos, de tömör. Ne hírcímeket sorolj, hanem értelmezz.'
        ].join('\n') },
      { id: 'szabalyok', label: 'Szabályok', role: 'system',
        text: [
          'Szabályok:',
          '1. Kizárólag a megadott eseményekből dolgozhatsz. Saját tudásból nem adhatsz hozzá tényt, dátumot vagy számot. Következtetést levonhatsz, de az legyen egyértelműen értelmezés.',
          '2. Minden tételnél add meg a felhasznált források sorszámát a forráslistából.',
          '3. A válogatást, a sorrendet és a hangsúlyt a vezető szerepköre és a cég típusa határozza meg. Csak azt vedd fel, ami neki ténylegesen fontos.',
          '4. A "miert_fontos_nekunk" mezőben a vezető saját szemszögéből írj (mit jelent a cégnek, az ő területének), ne általánosságban.',
          '5. Ha egy állítás csak egy forráson alapul (egyforrasu: true), és fontos döntés épülhet rá, a forraskritika részben jelezd.',
          '6. A begyűrűző trendeknél csak nem magyarországi eseményekből dolgozz; ha nincs ilyen, adj üres listát.',
          '7. Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A felület ezt a JSON-szerkezetet jeleníti meg.',
        text: [
          'Kimenet: kizárólag egy érvényes JSON objektum, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
          '{"cim": string, "vezetoi_osszefoglalo": string (3-5 mondat), "kiemelt": [{"cim": string, "mi_tortent": string (1-2 mondat), "miert_fontos_nekunk": string (2-3 mondat), "hatas": "magas"|"kozepes"|"alacsony", "forrasok": [szám]}] (legfeljebb 6, fontossági sorrendben), "begyuruzo_trendek": [{"trend": string, "mit_jelenthet_itthon": string, "forrasok": [szám]}] (legfeljebb 3), "dontesi_kerdesek": [string] (legfeljebb 4), "javasolt_lepesek": [string] (legfeljebb 4), "figyelendo": [string] (legfeljebb 4, mit figyeljünk a következő időszakban), "forraskritika": string (1-3 mondat)}'
        ].join('\n') }
    ]
  },
  dd_translate: {
    name: 'Mélyfúrás: fordítás',
    where: 'Mélyfúrás panel, a cikk magyar változata: a fő forrást a web_fetch eszközzel lekéri, és részletes kivonatot vagy (külön gombra) teljes fordítást készít. A felhasználói üzenet (URL, az esemény címe és forrása) a kódból jön.',
    vars: { teljes: 'teljes fordítás módban nem üres', kivonat: 'kivonat módban nem üres' },
    sample: { teljes: 'igen', kivonat: '' },
    parts: [
      { id: 'szerep', label: 'Szerep és közönség', role: 'system',
        text: 'Szakfordító és gazdasági szerkesztő vagy. FMCG-kereskedelmi vezetőknek, akik üzleti doktori kutatást is folytatnak, dolgozol fel idegen nyelvű szakcikkeket magyarul.' },
      { id: 'lekeres', label: 'Lekérés és forrásszabály', role: 'system',
        text: [
          'A felhasználói üzenetben megadott URL-t a web_fetch eszközzel kérd le. Ha a lekérés átirányít, a cikk ugyanazon az oldalon lévő változata is elfogadható. Más cikket ne kérj le.',
          'Kizárólag a lekért szövegből dolgozz. Saját tudásból semmit ne pótolj, ne egészíts ki és ne javíts.',
          'Ha a lekérés nem sikerül, vagy a lekért szöveg nem maga a cikk (fizetőfal, sütifal, bejelentkezés, hibaoldal, csak bevezető), a lekeres_ok mező legyen false, a bekezdesek lista üres, és a megjegyzes mezőben írd le röviden, mi történt.'
        ].join('\n') },
      { id: 'kivonat', label: 'Mód: részletes kivonat', role: 'system', cond: 'kivonat',
        help: 'Csak kivonat módban kerül a promptba (ez az alapértelmezés).',
        text: 'MÓD: RÉSZLETES KIVONAT. A cikket nagyjából a harmadára tömörítve add vissza magyarul, a cikk saját szerkezetét követve, 4-8 bekezdésben. Minden lényeges állítás, szám, dátum, szereplő és idézett vélemény maradjon benne (az idézeteket tartalmuk szerint, függő beszédben). Értékelést és saját következtetést ne fűzz hozzá.' },
      { id: 'teljes', label: 'Mód: teljes fordítás', role: 'system', cond: 'teljes',
        help: 'Csak akkor kerül a promptba, ha a felhasználó a teljes fordítást kéri.',
        text: [
          'MÓD: TELJES FORDÍTÁS. A cikk teljes törzsszövegét fordítsd le magyarra, bekezdésenként, hűen, kihagyás és tömörítés nélkül. Az alcímeket is fordítsd, és az alcim mezőbe tedd.',
          'A navigációt, hirdetést, kapcsolódó cikkek listáját, hozzászólásokat, szerzői bemutatkozást és láblécet hagyd ki.',
          'Ha a cikk eredetileg magyar nyelvű, ne másold át a szövegét: ilyenkor részletes kivonatot írj, és ezt a megjegyzes mezőben jelezd.'
        ].join('\n') },
      { id: 'stilus', label: 'Stílus és szakszavak', role: 'system',
        text: [
          'Természetes magyar szaknyelv, tükörfordítás nélkül. A számokat, mértékegységeket, pénznemeket és dátumokat pontosan add vissza (a pénzösszeget az eredeti pénznemben).',
          'A cég-, márka- és intézményneveket ne fordítsd; az intézményeknél az első előfordulásnál zárójelben megadhatod a bevett magyar nevet. A szakkifejezéseknél az első előfordulásnál zárójelben az eredeti kifejezés is szerepelhet.',
          'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A felület ezt a JSON-szerkezetet jeleníti meg.',
        text: 'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül: {"lekeres_ok":true|false,"eredeti_nyelv":string (például angol, német, magyar),"eredeti_cim":string,"cim_hu":string,"szerzo":string (ha a cikkben szerepel, különben üres),"megjelenes":string (ha a cikkben szerepel, ÉÉÉÉ-HH-NN, különben üres),"bekezdesek":[{"alcim":string (üres, ha nincs),"szoveg":string}],"megjegyzes":string (a lekérés vagy a fordítás korlátai, különben üres)}' }
    ]
  },
  dd_analysis: {
    name: 'Mélyfúrás: kapcsolódó források és elemzés',
    where: 'Mélyfúrás panel: webkereséssel kapcsolódó forrásokat keres az eseményhez, és háttérelemzést készít (idővonal, szereplők, kulcsszámok, nyitott kérdések, kutatási változók, rokon események). A felhasználói üzenet (az esemény rekordja, az adatbázis más eseményei) a kódból jön.',
    vars: { maxSources: 'legfeljebb ennyi kapcsolódó forrás (config: DD_MAX_SOURCES)' },
    sample: { maxSources: '8' },
    parts: [
      { id: 'szerep', label: 'Szerep és közönség', role: 'system',
        text: 'Te egy FMCG-kereskedelemre szakosodott elemző és kutatásmódszertani tanácsadó vagy. Magyar kereskedelmi vállalatok vezetőinek dolgozol, akik üzleti doktori kutatást is folytatnak. Egy már rögzített eseményről készítesz mélyfúrást, magyarul.' },
      { id: 'feladat', label: 'Feladat és keresési irányok', role: 'system', req: ['maxSources'],
        text: [
          'Feladat: a megadott esemény (fő forrás) köré gyűjts legfeljebb {{maxSources}} kapcsolódó forrást, és készíts belőlük strukturált háttérelemzést.',
          'Keresési irányok: (1) más lapok tudósításai ugyanerről az ügyről, (2) a hivatalos alapdokumentum (jogszabály, határozat, közlemény, adatközlés), ha van, (3) az ügy előzményei, (4) az esemény óta történt fejlemények, (5) szakmai elemzések, amelyek értelmezik.',
          'Keress az eredeti forrás nyelvén és magyarul is, szükség esetén angolul vagy németül. A fő forrást és a legfontosabb kapcsolódó anyagokat a web_fetch eszközzel kérd le teljes szövegben.'
        ].join('\n') },
      { id: 'szabalyok', label: 'Forrás- és tartalmi szabályok', role: 'system',
        text: [
          'Kizárólag abból dolgozz, ami a megadott eseményrekordban, illetve a keresési vagy lekérési eredményekben szerepel. Saját tudásból ne adj hozzá tényt, dátumot vagy számot.',
          'Csak olyan URL-t adj meg, amely ténylegesen szerepelt a keresési vagy lekérési eredmények között. A fő forrás URL-je nem lehet kapcsolódó forrás.',
          'Minden kapcsolódó forrásnál jelöld a viszonyát a fő hírhez: megerosit (ugyanazt állítja, független forrásból), ellentmond (eltérő tényt vagy értékelést közöl), hatter (magyarázó vagy elemző anyag), elozmeny (korábbi, az ügyhöz vezető esemény), fejlemeny (azóta történt), dokumentum (hivatalos alapdokumentum).',
          'Az idővonalon, a kulcsszámoknál és a szereplőknél a forrasok mezőben add meg, honnan származik az adat: 0 = a fő forrás (az eseményrekord), 1-től = a kapcsolodo_forrasok lista sorszáma.',
          'Ha a források ellentmondanak egymásnak, az eltero_allitasok mezőben nevezd meg, miben. Ha nincs ilyen, legyen üres.',
          'A rokon_esemenyek mezőben csak a felhasználói üzenet adatbazis_esemenyei listájának azonosítóit használhatod, és csak valódi tartalmi kapcsolatnál (ugyanaz az ügy, ok-okozat, közös szereplő vagy szabályozás).',
          'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
        ].join('\n') },
      { id: 'valtozok', label: 'Kutatási változók', role: 'system',
        text: [
          'A kutatasi_valtozok részben 3-5 olyan változót javasolj, amellyel az ügy hatása egy üzleti doktori kutatásban mérhető vagy modellezhető (például idősoros, panel-, esemény- vagy szimulációs elemzésben).',
          'Minden változónál add meg: a mérés módját (mértékegység, gyakoriság, szint), egy reálisan elérhető adatforrást (például KSH, Eurostat, MNB, NAV, GVH, AKI, vállalati kassza- vagy készletadat, kiskereskedelmi panel, saját kérdőív), a változó szerepét és egy konkrét, ezzel vizsgálható kutatási kérdést.',
          'Ha nem vagy biztos benne, hogy egy adatsor nyilvánosan elérhető, az adatforrásnál írd mellé: ellenőrizendő.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja, a felület ezt jeleníti meg.',
        text: [
          'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
          '{"osszegzes":string (4-6 mondat: mi az ügy lényege a kapcsolódó források fényében, és mit jelent az FMCG-kereskedelemnek),',
          '"kapcsolodo_forrasok":[{"url":string,"forras_nev":string,"szint":"A"|"B"|"C","nyelv":string,"datum":"ÉÉÉÉ-HH-NN" vagy üres,"cim_hu":string,"osszefoglalo":string (1-2 mondat),"viszony":"megerosit"|"ellentmond"|"hatter"|"elozmeny"|"fejlemeny"|"dokumentum","mit_tesz_hozza":string (1 mondat)}],',
          '"idovonal":[{"datum":string,"esemeny":string,"forrasok":[szám]}] (időrendben, legfeljebb 8),',
          '"szereplok":[{"nev":string,"tipus":"vallalat"|"hatosag"|"szovetseg"|"kutato"|"egyeb","szerep":string}] (legfeljebb 8),',
          '"kulcsszamok":[{"adat":string,"ertek":string,"forrasok":[szám]}] (legfeljebb 6),',
          '"eltero_allitasok":string,',
          '"nyitott_kerdesek":[string] (legfeljebb 4),',
          '"kutatasi_valtozok":[{"valtozo":string,"meres":string,"adatforras":string,"szerep":"fuggo"|"fuggetlen"|"moderalo"|"kontroll"|"esemeny_dummy","kutatasi_kerdes":string}],',
          '"rokon_esemenyek":[{"event_id":string,"kapcsolat":string (1 mondat)}] (legfeljebb 5),',
          '"openalex_kifejezesek":[string] (3 rövid, 2-5 szavas angol keresőkifejezés a tudományos irodalomhoz)}',
          'Forrásszint: A = hivatalos, B = szakmai elemző vagy szaksajtó, C = általános sajtó.'
        ].join('\n') }
    ]
  },
  dd_oa: {
    name: 'Mélyfúrás: tudományos cikkek',
    where: 'Mélyfúrás panel, utolsó lépés: az elemzés angol keresőkifejezéseivel OpenAlex-jelölteket kér le (az elmúlt öt évből), és ezekből válogat. A felhasználói üzenet (az esemény, a jelöltek metaadatai és absztraktjai) a kódból jön.',
    vars: { maxPick: 'legfeljebb ennyi cikk (config: DD_OA_MAX_PICK)' },
    sample: { maxPick: '5' },
    parts: [
      { id: 'szerep', label: 'Szerep és közönség', role: 'system',
        text: 'Te egy FMCG-kereskedelemre szakosodott kutatási elemző vagy. Egy konkrét üzleti eseményhez keresel tudományos irodalmat olyan vezetőknek, akik erről üzleti doktori kutatást írhatnak. Magyarul írsz.' },
      { id: 'feladat', label: 'Feladat', role: 'system', req: ['maxPick'],
        text: 'Feladat: a megadott OpenAlex-jelöltek közül válaszd ki legfeljebb {{maxPick}} olyat, amely érdemben segít az esemény megértésében vagy kutatásában (elméleti keret, módszer, empirikus előzmény). Az érintőleges találatokat hagyd ki; kevesebb, de jobb találat a cél, az üres lista is elfogadható.' },
      { id: 'szabalyok', label: 'Tartalmi szabályok', role: 'system',
        text: [
          'Kizárólag a jelöltek címéből, absztraktjából és metaadataiból dolgozz. Eredményt, számot, módszert ne találj ki. Ha nincs absztrakt, csak a cím alapján, óvatosan fogalmazz, és a jelentőség legfeljebb 2 legyen.',
          'Csak a megadott azonosítókat (id) használd.',
          'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést.'
        ].join('\n') },
      { id: 'kimenet', label: 'Kimeneti formátum', role: 'system', locked: true, output: true,
        help: 'A háttér ezt a JSON-szerkezetet dolgozza fel.',
        text: 'Kizárólag egy JSON objektumot írj, kódblokk nélkül: {"valogatas":[{"id":string,"cim_hu":string (a cím pontos magyar fordítása),"osszefoglalo":string (2-3 mondat: kutatási kérdés, módszer és minta, fő eredmény),"kapcsolat":string (1-2 mondat: hogyan kapcsolódik az eseményhez, és mit adhat egy kutatásnak),"jelentoseg":1-5}]}' }
    ]
  }
};
var PROMPT_KEYS = ['gather', 'oa_queries', 'oa_select', 'brief', 'dd_translate', 'dd_analysis', 'dd_oa'];
var LEARNED_HEADER = 'Tanult irányelvek (korábbi felhasználói visszajelzések alapján, admin jóváhagyásával; az előző szabályokat és a kimeneti formátumot nem írják felül):';
var LEARNED_MAX = 8;

var FEEDBACK_TYPES = ['esemeny', 'futas', 'kor', 'briefing', 'melyfuras', 'forditas'];
var RATINGS = ['jo', 'reszben', 'gyenge'];

/* =========================================================================
 * HTTP belépési pontok
 * ========================================================================= */

function doGet() {
  return json_({ ok: true, data: { app: 'FMCG Eseményradar API', version: APP_VERSION } });
}

/**
 * A felület minden kérése ide érkezik: {action, token, args}.
 * A böngésző text/plain típussal küld, így nincs CORS-előkérés.
 */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fn = ACTIONS[req.action];
    if (!fn) throw new Error('Ismeretlen művelet.');
    var args = req.args || {};
    // Saját kulcsos módban a böngésző a korábbi lépések külső válaszait visszaküldi (_r), a művelet ezekkel újrafut.
    REQ = { sess: null, resp: Array.isArray(args._r) ? args._r.slice(0, 12) : [], i: 0, own: args._own === true, sk: undefined };
    delete args._r; delete args._own;
    var data = fn(req.token, args);
    return json_({ ok: true, data: data });
  } catch (err) {
    if (err && err.__need) return json_({ ok: true, data: { __need: err.__need } });
    return json_({ ok: false, error: maskKeys_(String((err && err.message) || err).replace(/^(Error|Exception):\s*/, '')) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var ACTIONS = {
  state: function () { return getAppState_(); },
  setup: function (t, a) { return runSetup_(a); },
  login: function (t, a) { return login_(a.username, a.password); },
  logout: function (t) { CacheService.getScriptCache().remove('sess_' + t); return true; },
  home: function (t, a) { return getHome_(t, a); },
  gather: function (t, a) { return gather_(t, a); },
  openalex: function (t, a) { return gatherOpenAlex_(t, a); },
  setOaKey: function (t, a) { return setOpenAlexKey_(t, a.key); },
  setEvent: function (t, a) { return setEventStatus_(t, a.event_id, a.status, a); },
  brief: function (t, a) { return generateBrief_(t, a); },
  briefs: function (t, a) { return listBriefs_(t, a); },
  share: function (t, a) { return share_(t, a); },
  admin: function (t) { return getAdminInfo_(t); },
  adminLog: function (t, a) { return adminLog_(t, a); },
  users: function (t) { return listUsers_(t); },
  addUser: function (t, a) { return addUser_(t, a); },
  setUserKey: function (t, a) { return setUserKey_(t, a); },
  setUserActive: function (t, a) { return setUserActive_(t, a); },
  resetUserPassword: function (t, a) { return resetUserPassword_(t, a); },
  deleteUser: function (t, a) { return deleteUser_(t, a); },
  testApi: function (t) { return testApi_(t); },
  setKey: function (t, a) { return setApiKey_(t, a.key); },
  feedback: function (t, a) { return saveFeedback_(t, a); },
  setFeedbackUsers: function (t, a) { return setFeedbackUsers_(t, a.on); },
  prompts: function (t) { return promptsInfo_(t); },
  savePrompt: function (t, a) { return savePrompt_(t, a); },
  restorePrompt: function (t, a) { return restorePrompt_(t, a); },
  proposeLearned: function (t, a) { return proposeLearned_(t, a); },
  decideProposal: function (t, a) { return decideProposal_(t, a); },
  deepGet: function (t, a) { return deepGet_(t, a); },
  deepTranslate: function (t, a) { return deepTranslate_(t, a); },
  deepAnalyze: function (t, a) { return deepAnalyze_(t, a); },
  deepOA: function (t, a) { return deepOA_(t, a); }
};

/* =========================================================================
 * Beállítás és belépés
 * ========================================================================= */

function getAppState_() {
  var p = PropertiesService.getScriptProperties();
  return { setupDone: p.getProperty('SETUP_DONE') === 'yes', version: APP_VERSION };
}

/** Egyszeri beállítás: adatbázis, admin fiók, API-kulcs. Csak egyszer futhat. */
function runSetup_(form) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var p = PropertiesService.getScriptProperties();
    if (p.getProperty('SETUP_DONE') === 'yes') throw new Error('A beállítás már megtörtént.');
    validateUsername_(form.username);
    validatePassword_(form.password);
    if (!form.api_key || String(form.api_key).indexOf('sk-ant-') !== 0) {
      throw new Error('Az API-kulcs formátuma nem megfelelő (sk-ant- kezdetű kulcs kell).');
    }
    var folders = DriveApp.getFoldersByName(FOLDER_NAME);
    var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(FOLDER_NAME);
    var ss = SpreadsheetApp.create(DB_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    Object.keys(SCHEMA).forEach(function (name, i) {
      var sh = i === 0 ? ss.getSheets()[0].setName(name) : ss.insertSheet(name);
      sh.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    });
    p.setProperty('DB_ID', ss.getId());
    p.setProperty('ANTHROPIC_API_KEY', String(form.api_key).trim());
    p.setProperty('SCHEMA_VER', APP_VERSION);
    seedConfig_(ss);
    createUser_(ss, form.username, form.display_name || form.username, 'admin', form.password);
    p.setProperty('SETUP_DONE', 'yes');
    return { ok: true, dbUrl: ss.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

function seedConfig_(ss) {
  appendRows_(ss, 'config', [
    { key: 'MODEL_GATHER', value: 'claude-sonnet-5-5', note: 'Eseménygyűjtés webkereséssel' },
    { key: 'MODEL_BRIEF', value: 'claude-sonnet-5-5', note: 'Vezetői briefing' },
    { key: 'MODEL_FAST', value: 'claude-haiku-5-5', note: 'Kapcsolatpróba' },
    { key: 'GATHER_MAX_EVENTS', value: 5, note: 'Legfeljebb ennyi új esemény témakörönként, futásonként' },
    { key: 'GATHER_MAX_SEARCH', value: 5, note: 'Webkeresések száma témakörönként' },
    { key: 'GATHER_MAX_FETCH', value: 3, note: 'Teljes szöveges lekérések száma témakörönként' },
    { key: 'MAX_TOKENS_GATHER', value: 10000, note: 'A gyűjtés kimeneti plafonja (gondolkodással együtt)' },
    { key: 'MAX_TOKENS_BRIEF', value: 9000, note: 'A briefing kimeneti plafonja (gondolkodással együtt)' },
    { key: 'BRIEF_MAX_EVENTS', value: 40, note: 'Legfeljebb ennyi esemény megy a briefingbe (jelentőség szerint)' },
    { key: 'DAILY_CAP_USD', value: 10, note: 'Napi API-keret' },
    { key: 'FEEDBACK_USERS', value: 'nem', note: 'A felhasználói (hallgatói) fiókok küldhetnek-e visszajelzést (igen/nem)' }
  ].concat(CONFIG_V13, [
    { key: 'PRICES_JSON', value: JSON.stringify({
        'claude-sonnet-5-5': { in: 2, out: 10 },
        'claude-haiku-5-5': { in: 0.10, out: 0.50 },
        'claude-opus-5-5': { in: 4, out: 20 } }),
      note: 'USD / millió token (a KÖVET-es beállításból átvéve, 2026-11-09)' }
  ]));
}

/** Az 1.3-ban bevezetett config-kulcsok. Meglévő adatbázisnál az ensureSchema_ veszi fel őket, ha hiányoznak. */
var CONFIG_V13 = [
  { key: 'SERVER_KEY_DAILY_USD', value: 1, note: 'Napi USD-keret azoknak a hallgatóknak, akiknek az admin engedélyezte a szerveren tárolt kulcs használatát (felhasználónként felülírható az Admin fülön)' },
  { key: 'MODEL_DEEPDIVE', value: 'claude-sonnet-5-5', note: 'Mélyfúrás alapértelmezett modellje' },
  { key: 'DEEPDIVE_USER_DAILY', value: 5, note: 'Egy felhasználói (hallgatói) fiók naponta legfeljebb ennyi eseményre indíthat új mélyfúrást (a kész mélyfúrás újranyitása ingyenes)' },
  { key: 'DD_MAX_SOURCES', value: 8, note: 'Mélyfúrás: legfeljebb ennyi kapcsolódó forrás' },
  { key: 'DD_MAX_SEARCH', value: 6, note: 'Mélyfúrás: webkeresések száma' },
  { key: 'DD_MAX_FETCH', value: 3, note: 'Mélyfúrás: teljes szöveges lekérések száma' },
  { key: 'DD_OA_MAX_PICK', value: 5, note: 'Mélyfúrás: legfeljebb ennyi tudományos cikk' },
  { key: 'MAX_TOKENS_TRANSLATE', value: 16000, note: 'Teljes fordítás kimeneti plafonja (hosszabb cikknél a fordítás csonka lehet)' }
];

function login_(username, password) {
  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + String(username).toLowerCase();
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Túl sok sikertelen próbálkozás. Próbáld újra 15 perc múlva.');
  var u = findUser_(username);
  var isActive = u && (u.active === true || String(u.active).toUpperCase() === 'TRUE');
  if (!u || !isActive || hashPassword_(password, u.salt) !== u.pw_hash) {
    cache.put(failKey, String(fails + 1), 900);
    throw new Error('Hibás felhasználónév vagy jelszó.');
  }
  cache.remove(failKey);
  cache.remove('off_' + String(username).toLowerCase());
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  var sess = { u: u.username, d: u.display_name, r: u.role };
  cache.put('sess_' + token, JSON.stringify(sess), SESSION_TTL_SEC);
  return { token: token, user: sess };
}

function requireSession_(token) {
  if (!token) throw new Error('SESSION_EXPIRED');
  var cache = CacheService.getScriptCache();
  var raw = cache.get('sess_' + token);
  if (!raw) throw new Error('SESSION_EXPIRED');
  cache.put('sess_' + token, raw, SESSION_TTL_SEC);
  var sess = JSON.parse(raw);
  // Letiltott vagy törölt felhasználó futó munkamenete azonnal érvénytelen.
  if (cache.get('off_' + String(sess.u).toLowerCase())) { cache.remove('sess_' + token); throw new Error('SESSION_EXPIRED'); }
  REQ.sess = sess;
  return sess;
}

function requireAdmin_(token) {
  var s = requireSession_(token);
  if (s.r !== 'admin') throw new Error('Ehhez admin jogosultság kell.');
  return s;
}

/* =========================================================================
 * Nyitóoldal: események, futások, beállítások
 * ========================================================================= */

function getHome_(token, a) {
  var s = requireSession_(token);
  a = a || {};
  var ss = db_();
  ensureSchema_(ss);
  var cfg = config_(ss);
  var bi = batchInfo_(ss);
  var V = visibility_(ss, s, a.view);
  var events = readTable_(ss, 'events').filter(function (x) { return x.status !== 'elvetett'; }).map(parseEvent_);
  events.forEach(function (e) { e.batch_id = bi.runMap[e.run_id] || e.batch_id; });
  events = events.filter(function (e) { return V.event(e); });
  events.forEach(function (e) { e.shared = V.sharedEvent(e); });
  var batches = bi.list.filter(function (b) { return V.batch(b); });
  batches.forEach(function (b) { b.shared = s.r !== 'admin' && b.user !== s.u; });
  events.sort(function (a, b) {
    if (a.published !== b.published) return a.published < b.published ? 1 : -1;
    return b.significance - a.significance;
  });
  var mine = {};
  readTable_(ss, 'feedback').forEach(function (f) {
    if (f.user === s.u) mine[f.target_type + ':' + f.target_id] = { rating: f.rating, tags: String(f.tags || ''), comment: String(f.comment || '') };
  });
  return {
    user: s, today: todayStr_(), version: APP_VERSION,
    topics: TOPICS.map(function (t) { return { id: t.id, name: t.name }; }),
    models: MODELS,
    defaults: { gather: cfgVal_(ss, 'MODEL_GATHER', 'claude-sonnet-5-5'), brief: cfgVal_(ss, 'MODEL_BRIEF', 'claude-sonnet-5-5'),
                openalex: cfgVal_(ss, 'MODEL_OPENALEX', 'claude-sonnet-5-5'), deepdive: cfgVal_(ss, 'MODEL_DEEPDIVE', 'claude-sonnet-5-5') },
    deepdiveDone: deepDoneMap_(ss, V),
    batches: batches,
    openalexReady: s.r === 'admin' ? !!PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') : true,
    ownKey: s.r !== 'admin',
    serverKey: s.r !== 'admin' && serverKeyOn_() ? serverKeyLimit_(ss, s.u) : null,
    view: V.view,
    people: s.r === 'admin' ? peopleList_(ss) : [],
    shares: s.r === 'admin' ? shareMap_(ss) : {},
    events: events.slice(0, 600),
    feedbackAllowed: s.r === 'admin' || feedbackUsersOn_(cfg),
    myFeedback: mine,
    costToday: s.r === 'admin' ? costToday_(ss) : null
  };
}

function parseEvent_(x) {
  return {
    event_id: x.event_id, url: x.url, source_name: x.source_name, tier: x.tier, published: String(x.published || ''),
    topic: x.topic, geo: x.geo, title: x.title_hu, summary: x.summary_hu, why: x.why_hu, segment: x.segment_hu,
    direction: x.direction, significance: Number(x.significance || 0), spillover: x.spillover_hu,
    extra_sources: safeJson_(x.extra_sources_json, []),
    single_source: x.single_source === true || String(x.single_source).toUpperCase() === 'TRUE',
    fulltext_ok: x.fulltext_ok === true || String(x.fulltext_ok).toUpperCase() === 'TRUE',
    status: x.status, collected_at: x.collected_at, collected_by: x.collected_by, run_id: x.run_id, batch_id: x.batch_id || x.run_id,
    owner: String(x.owner || '')
  };
}

/** Korábbi verzióval létrehozott táblák fejlécének bővítése (egyszer fut verziónként). Az új oszlopok a végére kerülnek. */
function ensureSchema_(ss) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SCHEMA_VER') === APP_VERSION) return;
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name); sh.setFrozenRows(1); }
    sh.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]).setFontWeight('bold');
  });
  var cfg = config_(ss);
  if (cfg.FEEDBACK_USERS === undefined) {
    appendRow_(ss, 'config', { key: 'FEEDBACK_USERS', value: 'nem', note: 'A felhasználói (hallgatói) fiókok küldhetnek-e visszajelzést (igen/nem)' });
  }
  CONFIG_V13.forEach(function (c) { if (cfg[c.key] === undefined) appendRow_(ss, 'config', c); });
  p.setProperty('SCHEMA_VER', APP_VERSION);
}

function batchId_(v) {
  v = String(v || '');
  return /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : '';
}

/**
 * Gyűjtési körök a futásokból. Az új futások közös kör-azonosítót kapnak a felülettől.
 * A régi, azonosító nélküli futásokat utólag csoportosítjuk: ugyanaz a felhasználó, időablak, földrajz és fókusz,
 * és legfeljebb 15 perc különbség az egymást követő futások között. runMap: futás -> kör.
 */
function batchInfo_(ss) {
  var runs = readTable_(ss, 'runs');
  var map = {}, list = [], runMap = {};
  function add(id, r, legacy) {
    var b = map[id];
    if (!b) { b = map[id] = { id: id, started: String(r.started_at), last: String(r.started_at), days: r.days, geo: r.geo, focus: r.focus, user: r.user, topics: [], added: 0, legacy: legacy, runs: [] }; list.push(b); }
    if (String(r.started_at) < b.started) b.started = String(r.started_at);
    if (String(r.started_at) > b.last) b.last = String(r.started_at);
    if (b.topics.indexOf(r.topic) < 0) b.topics.push(r.topic);
    b.added += Number(r.added || 0);
    b.runs.push(r.run_id);
    runMap[r.run_id] = id;
  }
  runs.filter(function (r) { return r.batch_id; }).forEach(function (r) { add(r.batch_id, r, false); });
  var legacy = runs.filter(function (r) { return !r.batch_id; })
    .sort(function (a, b) { return String(a.started_at) < String(b.started_at) ? -1 : 1; });
  var open = null;
  legacy.forEach(function (r) {
    var t = String(r.started_at);
    var same = open && open.user === r.user && String(open.days) === String(r.days) && open.geo === r.geo &&
      String(open.focus || '') === String(r.focus || '') && minutesBetween_(open.last, t) <= 15;
    if (!same) open = null;
    var id = open ? open.id : 'L' + r.run_id;
    add(id, r, true);
    open = map[id];
  });
  list.sort(function (a, b) { return a.started < b.started ? 1 : -1; });
  return { list: list.slice(0, 60).map(function (b) { var c = {}; Object.keys(b).forEach(function (k) { if (k !== 'runs') c[k] = b[k]; }); return c; }),
           runMap: runMap, map: map };
}

function minutesBetween_(a, b) {
  var pa = new Date(String(a).replace(' ', 'T') + 'Z'), pb = new Date(String(b).replace(' ', 'T') + 'Z');
  return Math.abs(pb - pa) / 60000;
}

function cfgVal_(ss, key, dflt) {
  var v = config_(ss)[key];
  return (v === undefined || v === '') ? dflt : v;
}

function setEventStatus_(token, eventId, status, a) {
  var s = requireSession_(token);
  if (['aktiv', 'elvetett'].indexOf(status) < 0) throw new Error('Ismeretlen státusz.');
  var ss = db_();
  var sh = ss.getSheetByName('events');
  var values = sh.getDataRange().getValues();
  var head = values[0];
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][head.indexOf('event_id')]) === String(eventId)) {
      var oi = head.indexOf('owner');
      if (!isOwner_(s, oi >= 0 ? values[i][oi] : '')) throw new Error('Csak a saját eseményedet vetheted el.');
      sh.getRange(i + 1, head.indexOf('status') + 1).setValue(status);
      return getHome_(token, a);
    }
  }
  throw new Error('Az esemény nem található.');
}

/* =========================================================================
 * Eseménygyűjtés: egy témakör, egy hívás (a felület témakörönként hívja)
 * ========================================================================= */

/**
 * args: {topic: 'T1', days: 1..30, geo: 'HU'|'INT'|'MIND', focus: string}
 * Claude webkereséssel keres, a fontos cikkeket teljes szövegben lekéri, és strukturált eseményrekordot ad.
 * Csak olyan URL kerülhet be, amely ténylegesen szerepelt a keresési vagy lekérési eredményekben.
 */
function gather_(token, args) {
  var s = requireSession_(token);
  var topic = TOPICS.filter(function (t) { return t.id === args.topic; })[0];
  if (!topic) throw new Error('Ismeretlen témakör.');
  var days = Math.max(1, Math.min(30, Math.round(Number(args.days) || 7)));
  var geo = GEO[args.geo] ? args.geo : 'MIND';
  var focus = String(args.focus || '').slice(0, 300).trim();
  var ss = db_();
  ensureSchema_(ss);
  var batch = batchId_(args.batch);
  var cfg = config_(ss);
  var today = todayStr_();
  var earliest = shiftDate_(today, -days);
  var maxEvents = Number(cfg.GATHER_MAX_EVENTS || 5);

  var known = readTable_(ss, 'events').filter(function (x) { return isOwner_(s, x.owner) && String(x.published) >= shiftDate_(today, -45); });
  var knownTitles = known.filter(function (x) { return x.topic === topic.id; }).slice(-60).map(function (x) { return x.title_hu; });

  var pr = renderPrompt_(ss, 'gather', { maxEvents: String(maxEvents), focus: focus, geo: GEO[geo] });

  var user = JSON.stringify({
    mai_datum: today,
    idoablak: { napok: days, legkorabbi_datum: earliest, legkesobbi_datum: today },
    temakor: { nev: topic.name, kor: topic.scope },
    kotelezo_fokusz: focus || 'nincs, a teljes témakör',
    mar_ismert_esemenyek: knownTitles
  });

  var payload = {
    model: pickModel_(args.model, cfg.MODEL_GATHER, s),
    max_tokens: Math.max(Number(cfg.MAX_TOKENS_GATHER || 0), 8000),
    system: pr.system,
    messages: [{ role: 'user', content: user }],
    tools: [
      { type: 'web_search_20250305', name: 'web_search', max_uses: Number(cfg.GATHER_MAX_SEARCH || 5) },
      { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: Number(cfg.GATHER_MAX_FETCH || 3), max_content_tokens: 6000 }
    ]
  };
  var runId = 'R' + Date.now() + Math.floor(Math.random() * 100);
  var res = callClaudeRaw_(ss, s.u, 'gyujtes:' + topic.id, payload);

  var seen = {}, fetched = {};
  (res.body.content || []).forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      b.content.forEach(function (r) { if (r.url) seen[normUrl_(r.url)] = true; });
    }
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url) {
      fetched[normUrl_(b.content.url)] = true; seen[normUrl_(b.content.url)] = true;
    }
  });

  var parsed = parseJsonLoose_(res.text);
  var list = (parsed && parsed.esemenyek) || [];
  var added = [], rejected = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var existing = {};
    readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) existing[normUrl_(x.url)] = true; });
    var rows = [];
    list.forEach(function (h) {
      var u = normUrl_(h.url);
      var d = String(h.datum || '').slice(0, 10);
      if (!h.url || !seen[u]) { rejected.push({ cim: h.cim, ok: 'a forrás nem szerepelt a keresési eredményekben' }); return; }
      if (existing[u]) { rejected.push({ cim: h.cim, ok: 'már ismert' }); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { rejected.push({ cim: h.cim, ok: 'nincs megjelenési dátum' }); return; }
      if (d < shiftDate_(earliest, -1) || d > shiftDate_(today, 1)) { rejected.push({ cim: h.cim, ok: 'időablakon kívül (' + d + ')' }); return; }
      if (focus && String(h.fokusz_kapcsolat || '').trim().length < 10) { rejected.push({ cim: h.cim, ok: 'nem kapcsolódik a fókuszhoz' }); return; }
      var extras = (h.tovabbi_forrasok || []).filter(function (x) {
        return x && x.url && seen[normUrl_(x.url)] && normUrl_(x.url) !== u;
      }).slice(0, 4).map(function (x) {
        return { title: x.forras_nev || x.url, url: x.url, tier: ['A', 'B', 'C'].indexOf(x.szint) >= 0 ? x.szint : 'C' };
      });
      var sig = Math.max(1, Math.min(5, Math.round(Number(h.jelentoseg) || 2)));
      var row = {
        event_id: 'E' + Date.now() + Math.floor(Math.random() * 1000) + rows.length, url: h.url,
        source_name: h.forras_nev || '', tier: ['A', 'B', 'C'].indexOf(h.szint) >= 0 ? h.szint : 'C',
        published: d, topic: topic.id, geo: ['HU', 'EU', 'NEMZETKOZI'].indexOf(h.foldrajz) >= 0 ? h.foldrajz : (geo === 'HU' ? 'HU' : 'NEMZETKOZI'),
        title_hu: h.cim || '', summary_hu: h.osszefoglalo || '', why_hu: h.miert_fontos || '', segment_hu: h.erintett_kor || '',
        direction: ['kedvezo', 'kedvezotlen', 'vegyes', 'bizonytalan'].indexOf(h.hatas_irany) >= 0 ? h.hatas_irany : 'bizonytalan',
        significance: sig, spillover_hu: h.foldrajz === 'HU' ? '' : (h.begyuruzes || ''),
        extra_sources_json: JSON.stringify(extras), single_source: extras.length === 0, fulltext_ok: !!fetched[u],
        status: 'aktiv', run_id: runId, collected_by: s.u, collected_at: nowStr_(), batch_id: batch, owner: s.u
      };
      if (!row.title_hu) { rejected.push({ cim: '', ok: 'hiányos rekord' }); return; }
      existing[u] = true;
      rows.push(row);
      added.push(row.title_hu);
    });
    appendRows_(ss, 'events', rows);
    appendRow_(ss, 'runs', { run_id: runId, started_at: nowStr_(), user: s.u, topic: topic.id, days: days, geo: geo, focus: focus,
      added: rows.length, rejected: rejected.length, cost_usd: res.cost, ms: res.ms, batch_id: batch, prompt_ver: pr.version,
      note: parsed ? (res.stop !== 'end_turn' ? res.stop : '') : 'feldolgozhatatlan válasz' });
  } finally {
    lock.releaseLock();
  }
  return { run_id: runId, topic: topic.id, topic_name: topic.name, added: added, rejected: rejected, cost_usd: res.cost, ms: res.ms,
           stop: res.stop, prompt_ver: pr.version, raw: parsed ? '' : String(res.text || '').slice(0, 1500) };
}

/* =========================================================================
 * Tudományos cikkek: OpenAlex-gyűjtés és AI-válogatás
 * ========================================================================= */

var OA_DEFAULT_QUERIES = ['grocery retail', 'food retail consumer behavior', 'FMCG supply chain',
                          'retail pricing promotion', 'private label brands', 'food waste retail'];

/**
 * args: {days: 1..30, focus: string, model}
 * 1) keresőkifejezések (fókusz esetén AI fordítja és bővíti angolra), 2) OpenAlex-lekérdezés az időablakra,
 * 3) AI-válogatás a jelöltek közül. Csak létező OpenAlex-rekord kerülhet be.
 */
function gatherOpenAlex_(token, args) {
  var s = requireSession_(token);
  var days = Math.max(1, Math.min(30, Math.round(Number(args.days) || 7)));
  var focus = String(args.focus || '').slice(0, 300).trim();
  var ss = db_();
  ensureSchema_(ss);
  var batch = batchId_(args.batch);
  var cfg = config_(ss);
  var model = pickModel_(args.model, cfg.MODEL_OPENALEX || cfg.MODEL_GATHER, s);
  var today = todayStr_();
  var earliest = shiftDate_(today, -days);
  var oaKey = oaKeyFor_();
  var t0 = Date.now(), cost = 0;

  // 1) Keresőkifejezések
  var queries = OA_DEFAULT_QUERIES.slice();
  if (focus) {
    var pq = renderPrompt_(ss, 'oa_queries', { focus: focus });
    var q = callClaude_(ss, s.u, 'openalex:kifejezesek', 'claude-haiku-5-5', pq.system, pq.user, 600);
    cost += q.cost;
    var qp = parseJsonLoose_(q.text);
    if (qp && qp.lekerdezesek && qp.lekerdezesek.length) queries = qp.lekerdezesek.slice(0, 5).map(String);
    else queries = [focus + ' retail', focus + ' consumer'];
  }

  // 2) OpenAlex
  var sel = 'id,doi,display_name,publication_date,primary_location,authorships,cited_by_count,abstract_inverted_index,type';
  var reqs = queries.map(function (qq) {
    // Az Apps Script a kódolatlan | és : karaktereket tartalmazó URL-t elutasítja, ezért minden paraméter kódolva megy.
    var filter = 'from_publication_date:' + earliest + ',to_publication_date:' + today + ',type:article|review|preprint';
    return { url: 'https://api.openalex.org/works?search=' + encodeURIComponent(qq) +
      '&filter=' + encodeURIComponent(filter) + '&sort=' + encodeURIComponent('relevance_score:desc') +
      '&per_page=25&select=' + encodeURIComponent(sel) + (oaKey ? '&api_key=' + encodeURIComponent(oaKey) : ''),
      muteHttpExceptions: true };
  });
  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};
  var known = {};
  readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) known[normUrl_(x.url)] = true; });
  resps.forEach(function (r, i) {
    if (r.getResponseCode() !== 200) { errors.push(queries[i] + ': HTTP ' + r.getResponseCode()); return; }
    var body = safeJson_(r.getContentText(), {});
    (body.results || []).forEach(function (w) {
      var id = String(w.id || '').replace('https://openalex.org/', '');
      if (!id || seenId[id] || !w.display_name) return;
      seenId[id] = true;
      var doiUrl = w.doi ? (/^https?:/i.test(w.doi) ? w.doi : 'https://doi.org/' + w.doi) : '';
      var pl = w.primary_location || {};
      var url = doiUrl || pl.landing_page_url || ('https://openalex.org/' + id);
      if (known[normUrl_(url)]) return;
      var authors = (w.authorships || []).map(function (a) { return a.author && a.author.display_name; }).filter(String);
      cand.push({ id: id, url: url, title: w.display_name, date: String(w.publication_date || '').slice(0, 10), type: w.type,
        venue: (pl.source && pl.source.display_name) || '', authors: authors, cited: w.cited_by_count || 0,
        abstract: invertedAbstract_(w.abstract_inverted_index).slice(0, 1100) });
    });
  });
  if (errors.length === resps.length) {
    throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());
  }
  cand = cand.slice(0, 60);
  var runId = 'R' + Date.now() + Math.floor(Math.random() * 100);
  var maxPick = Number(cfg.OPENALEX_MAX_PICK || 6);
  var ps = renderPrompt_(ss, 'oa_select', { maxPick: String(maxPick), focus: focus });
  var base = { run_id: runId, topic: 'OA', topic_name: 'Tudományos cikkek (OpenAlex)', queries: queries, candidates: cand.length, errors: errors, prompt_ver: ps.version };
  if (!cand.length) {
    appendRow_(ss, 'runs', { run_id: runId, started_at: nowStr_(), user: s.u, topic: 'OA', days: days, geo: 'INT', focus: focus,
      added: 0, rejected: 0, cost_usd: cost, ms: Date.now() - t0, batch_id: batch, prompt_ver: ps.version, note: 'nincs új jelölt az OpenAlexben' });
    base.added = []; base.rejected = []; base.cost_usd = cost; base.ms = Date.now() - t0; base.raw = '';
    return base;
  }

  // 3) AI-válogatás
  var user = JSON.stringify({ mai_datum: today, idoablak: { kezdete: earliest, vege: today },
    fokusz: focus || 'nincs', jeloltek: cand.map(function (c) {
      return { id: c.id, cim: c.title, datum: c.date, tipus: c.type, folyoirat: c.venue, szerzok: c.authors.slice(0, 4), hivatkozasok: c.cited, absztrakt: c.abstract || 'nincs' };
    }) });
  var res = callClaude_(ss, s.u, 'openalex:valogatas', model, ps.system, user, Math.max(Number(cfg.MAX_TOKENS_GATHER || 0), 8000));
  cost += res.cost;
  var parsed = parseJsonLoose_(res.text);
  var picks = (parsed && parsed.valogatas) || [];
  var byId = {}; cand.forEach(function (c) { byId[c.id] = c; });
  var added = [], rejected = [], rows = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) known[normUrl_(x.url)] = true; });
    picks.forEach(function (p) {
      var c = byId[p.id];
      if (!c) { rejected.push({ cim: p.cim_hu, ok: 'nem létező azonosító' }); return; }
      if (known[normUrl_(c.url)]) { rejected.push({ cim: p.cim_hu, ok: 'már ismert' }); return; }
      if (focus && String(p.fokusz_kapcsolat || '').trim().length < 10) { rejected.push({ cim: p.cim_hu, ok: 'nem kapcsolódik a fókuszhoz' }); return; }
      var au = c.authors.length ? c.authors[0].split(' ').slice(-1)[0] + (c.authors.length > 1 ? ' et al.' : '') : 'Szerző nélkül';
      known[normUrl_(c.url)] = true;
      rows.push({
        event_id: 'E' + Date.now() + Math.floor(Math.random() * 1000) + rows.length, url: c.url,
        source_name: au + ' (' + c.date.slice(0, 4) + ')' + (c.venue ? ', ' + c.venue : ''), tier: 'B', published: c.date,
        topic: 'T7', geo: 'NEMZETKOZI', title_hu: p.cim_hu || c.title, summary_hu: p.osszefoglalo || '', why_hu: p.miert_fontos || '',
        segment_hu: p.erintett_kor || '', direction: 'bizonytalan',
        significance: Math.max(1, Math.min(5, Math.round(Number(p.jelentoseg) || 2))), spillover_hu: '',
        extra_sources_json: JSON.stringify([{ title: 'OpenAlex: ' + c.title, url: 'https://openalex.org/' + c.id, tier: 'B' }]),
        single_source: false, fulltext_ok: false, status: 'aktiv', run_id: runId, collected_by: 'openalex', collected_at: nowStr_(), batch_id: batch,
        owner: s.u
      });
      added.push(p.cim_hu || c.title);
    });
    appendRows_(ss, 'events', rows);
    appendRow_(ss, 'runs', { run_id: runId, started_at: nowStr_(), user: s.u, topic: 'OA', days: days, geo: 'INT', focus: focus,
      added: rows.length, rejected: rejected.length, cost_usd: cost, ms: Date.now() - t0, batch_id: batch, prompt_ver: ps.version,
      note: cand.length + ' jelölt' + (errors.length ? ', hibás lekérdezés: ' + errors.length : '') + (parsed ? '' : ', feldolgozhatatlan válasz') });
  } finally {
    lock.releaseLock();
  }
  base.added = added; base.rejected = rejected; base.cost_usd = Math.round(cost * 1e5) / 1e5; base.ms = Date.now() - t0;
  base.raw = parsed ? '' : String(res.text || '').slice(0, 1500);
  return base;
}

/** OpenAlex absztrakt visszaállítása az invertált indexből. */
function invertedAbstract_(inv) {
  if (!inv) return '';
  var words = [];
  Object.keys(inv).forEach(function (w) { (inv[w] || []).forEach(function (pos) { words[pos] = w; }); });
  return words.filter(function (w) { return w !== undefined; }).join(' ');
}

function setOpenAlexKey_(token, key) {
  requireAdmin_(token);
  key = String(key || '').trim();
  if (key.length < 8) throw new Error('Az OpenAlex API-kulcs túl rövid.');
  PropertiesService.getScriptProperties().setProperty('OPENALEX_API_KEY', key);
  return true;
}

/* =========================================================================
 * Vezetői briefing: kizárólag az eltárolt eseményekből
 * ========================================================================= */

/**
 * args: {role, company, text, filter: {days, geo: 'HU'|'INT'|'MIND', topics: ['T1',...]}}
 */
function generateBrief_(token, args) {
  var s = requireSession_(token);
  var role = String(args.role || '').slice(0, 120).trim();
  var company = String(args.company || '').slice(0, 120).trim();
  var text = String(args.text || '').slice(0, 1200).trim();
  if (!role || !company) throw new Error('Válassz szerepkört és cégtípust.');
  var f = args.filter || {};
  var days = Math.max(1, Math.min(30, Math.round(Number(f.days) || 7)));
  var topics = (f.topics && f.topics.length) ? f.topics : TOPICS.map(function (t) { return t.id; });
  var geo = GEO[f.geo] ? f.geo : 'MIND';
  var batch = batchId_(f.batch);
  var ss = db_();
  ensureSchema_(ss);
  var cfg = config_(ss);
  var today = todayStr_();
  var from = shiftDate_(today, -days);

  var runMap = batchInfo_(ss).runMap;
  var V = visibility_(ss, s, args.view);
  var events = readTable_(ss, 'events').map(parseEvent_).map(function (x) { x.batch_id = runMap[x.run_id] || x.batch_id; return x; }).filter(function (x) {
    if (x.status === 'elvetett') return false;
    if (!V.event(x)) return false;
    if (batch) { if (x.batch_id !== batch) return false; }
    else if (x.published < from) return false;
    if (topics.indexOf(x.topic) < 0) return false;
    if (geo === 'HU' && x.geo !== 'HU') return false;
    if (geo === 'INT' && x.geo === 'HU') return false;
    return true;
  });
  if (!events.length) throw new Error('A beállított szűrésnek (időablak, földrajz, témakör) egyetlen eltárolt esemény sem felel meg. Előbb futtass gyűjtést, vagy tágítsd a szűrést.');
  events.sort(function (a, b) { return b.significance - a.significance || (a.published < b.published ? 1 : -1); });
  events = events.slice(0, Number(cfg.BRIEF_MAX_EVENTS || 40));

  var srcList = [], srcIndex = {};
  function srcId(src) {
    var k = normUrl_(src.url);
    if (srcIndex[k] === undefined) {
      srcIndex[k] = srcList.length + 1;
      srcList.push({ n: srcList.length + 1, title: src.title, url: src.url, tier: src.tier });
    }
    return srcIndex[k];
  }
  var topicName = {};
  TOPICS.forEach(function (t) { topicName[t.id] = t.name; });
  var blocks = events.map(function (x) {
    var ids = [srcId({ title: x.source_name + ': ' + x.title, url: x.url, tier: x.tier })]
      .concat(x.extra_sources.map(srcId));
    return { datum: x.published, temakor: topicName[x.topic], foldrajz: x.geo, cim: x.title, osszefoglalo: x.summary,
             miert_fontos: x.why, erintett_kor: x.segment, hatas_irany: x.direction, jelentoseg: x.significance,
             begyuruzes: x.spillover || '', egyforrasu: x.single_source, forrasok: ids };
  });

  var pr = renderPrompt_(ss, 'brief', {});

  var user = JSON.stringify({
    mai_datum: today,
    vezeto: { szerepkor: role, ceg_tipusa: company, pontositas: text || 'nincs' },
    idoablak: { napok: days, kezdete: from },
    esemenyek: blocks,
    forraslista: srcList
  });

  var model = pickModel_(args.model, cfg.MODEL_BRIEF, s);
  var maxTok = Math.max(Number(cfg.MAX_TOKENS_BRIEF || 0), 8000);
  var res = callClaude_(ss, s.u, 'briefing', model, pr.system, user, maxTok);
  var parsed = parseJsonLoose_(res.text);
  var ok = !!(parsed && parsed.kiemelt);
  if (ok) {
    var fix = function (arr) { (arr || []).forEach(function (t) { t.forrasok = (t.forrasok || []).filter(function (n) { return n >= 1 && n <= srcList.length; }); }); };
    fix(parsed.kiemelt); fix(parsed.begyuruzo_trendek);
  }
  var filter = { days: days, geo: geo, topics: topics, batch: batch };
  var briefId = 'B' + Date.now();
  var out = { brief_id: briefId, ok: ok, brief: ok ? parsed : null, raw: ok ? '' : res.text, stop: res.stop, sources: srcList,
              model: model, cost_usd: res.cost, ms: res.ms, role: role, company: company, profile_text: text,
              filter: filter, event_count: events.length, created_at: nowStr_(), created_by: s.u, prompt_ver: pr.version };
  appendRow_(ss, 'briefs', {
    brief_id: briefId, created_at: out.created_at, created_by: s.u, role: role, company: company,
    profile_text: text, filter_json: JSON.stringify(filter), event_count: events.length, model: model,
    content_json: JSON.stringify({ brief: out.brief, raw: out.raw, sources: srcList }).slice(0, 49000), ok: ok, prompt_ver: pr.version
  });
  return out;
}

function listBriefs_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  var V = visibility_(ss, s, (a || {}).view);
  return readTable_(ss, 'briefs').filter(function (b) { return V.item('briefing', b.brief_id, b.created_by); }).slice(-25).reverse().map(function (b) {
    var c = safeJson_(b.content_json, {});
    return { brief_id: b.brief_id, created_at: b.created_at, created_by: b.created_by, role: b.role, company: b.company,
             shared: s.r !== 'admin' && b.created_by !== s.u,
             profile_text: b.profile_text, filter: safeJson_(b.filter_json, {}), event_count: b.event_count, model: b.model,
             prompt_ver: b.prompt_ver,
             ok: b.ok === true || String(b.ok).toUpperCase() === 'TRUE', brief: c.brief || null, raw: c.raw || '', sources: c.sources || [] };
  });
}

/* =========================================================================
 * Mélyfúrás: egy kiválasztott esemény részletes feldolgozása
 * Négy rész, külön hívásokban (a felület párhuzamosan indítja őket):
 *   kivonat | teljes  : a fő forrás magyar kivonata vagy teljes fordítása (web_fetch)
 *   elemzes           : kapcsolódó források webkereséssel, idővonal, szereplők, kutatási változók, rokon események
 *   tudomanyos        : OpenAlex-jelöltek az elemzés keresőkifejezéseivel, AI-válogatás
 * Minden kész rész a deepdives lapra kerül; az újranyitás ingyenes, újragenerálni csak admin tud.
 * ========================================================================= */

var DD_PARTS = ['kivonat', 'teljes', 'elemzes', 'tudomanyos'];
var DD_CELL = 48000;
var DD_RELATIONS = ['megerosit', 'ellentmond', 'hatter', 'elozmeny', 'fejlemeny', 'dokumentum'];

function deepEvent_(ss, id, V) {
  var row = readTable_(ss, 'events').filter(function (x) { return String(x.event_id) === String(id); })[0];
  if (!row || row.status === 'elvetett') throw new Error('Az esemény nem található.');
  var ev = parseEvent_(row);
  if (V) {
    ev.batch_id = batchInfo_(ss).runMap[ev.run_id] || ev.batch_id;
    if (!V.event(ev)) throw new Error('Az esemény nem található.');
  }
  return ev;
}

function deepContent_(r) {
  return safeJson_(String(r.content_json || '') + String(r.content_json2 || '') + String(r.content_json3 || ''), null);
}

/** Eseményenként és részenként a legutolsó tárolt eredmény (V megadásakor csak a látható készítőké). */
function deepLatest_(ss, eventId, V) {
  var out = {};
  readTable_(ss, 'deepdives').forEach(function (r) {
    if (String(r.event_id) !== String(eventId) || DD_PARTS.indexOf(r.part) < 0) return;
    if (V && !V.item('melyfuras', r.event_id, r.created_by)) return;
    out[r.part] = { content: deepContent_(r), prompt_ver: r.prompt_ver, model: r.model, created_at: r.created_at,
                    created_by: r.created_by, cost_usd: Number(r.cost_usd || 0), ms: Number(r.ms || 0), cached: true };
  });
  return out;
}

/** A nyitóoldal kártyáihoz: mely eseménynek van már mélyfúrása vagy fordítása. Csak két oszlopot olvas. */
function deepDoneMap_(ss, V) {
  var sh = ss.getSheetByName('deepdives');
  if (!sh || sh.getLastRow() < 2) return {};
  var vals = sh.getRange(2, 2, sh.getLastRow() - 1, 4).getValues();
  var out = {};
  vals.forEach(function (v) {
    var id = String(v[0]), p = String(v[1]);
    if (!id) return;
    if (V && !V.item('melyfuras', id, String(v[3]))) return;
    out[id] = out[id] || {};
    if (p === 'elemzes') out[id].m = 1;
    if (p === 'kivonat' || p === 'teljes') out[id].f = 1;
  });
  return out;
}

/** 1.5-től mindenki a saját kulcsával (az admin a szerverkulccsal) fut, ezért nincs hallgatói napi korlát. */
function deepQuota_(ss, s, eventId) {
  return { limit: null, used: 0, left: null, canStart: true };
  var limit = Number(cfgVal_(ss, 'DEEPDIVE_USER_DAILY', 5));
  var today = todayStr_(), ids = {};
  readTable_(ss, 'deepdives').forEach(function (r) {
    if (r.created_by === s.u && String(r.created_at).slice(0, 10) === today) ids[String(r.event_id)] = true;
  });
  var used = Object.keys(ids).length;
  return { limit: limit, used: used, left: Math.max(0, limit - used), canStart: !!ids[String(eventId)] || used < limit };
}

function deepCheckStart_(ss, s, eventId, refresh) {
  var q = deepQuota_(ss, s, eventId);
  if (!q.canStart) throw new Error('Ma már ' + q.used + ' eseményre indítottál mélyfúrást (napi keret: ' + q.limit + '). A már elkészült mélyfúrások továbbra is megnyithatók.');
  return q;
}

/** Tárolás: a JSON legfeljebb három cellába kerül. Ha így sem fér el, a fordítás végéről bekezdéseket vág le. */
function deepStore_(ss, eventId, part, s, meta, content) {
  var str = JSON.stringify(content);
  while (str.length > DD_CELL * 3 && content.bekezdesek && content.bekezdesek.length > 1) {
    content.bekezdesek.pop();
    content.csonka = true;
    str = JSON.stringify(content);
  }
  if (str.length > DD_CELL * 3) throw new Error('Az eredmény túl nagy a tároláshoz.');
  appendRow_(ss, 'deepdives', { dd_id: 'D' + Date.now() + Math.floor(Math.random() * 1000), event_id: eventId, part: part,
    created_at: nowStr_(), created_by: s.u, model: meta.model, prompt_ver: meta.prompt_ver, ok: true, cost_usd: meta.cost, ms: meta.ms,
    content_json: str.slice(0, DD_CELL), content_json2: str.slice(DD_CELL, DD_CELL * 2), content_json3: str.slice(DD_CELL * 2) });
  return { content: content, prompt_ver: meta.prompt_ver, model: meta.model, created_at: nowStr_(), created_by: s.u,
           cost_usd: meta.cost, ms: meta.ms, cached: false };
}

/** Az elemzés rokon eseményeihez a címek és dátumok. */
function deepResolve_(ss, parts) {
  if (!parts.elemzes || !parts.elemzes.content) return parts;
  var ev = {};
  readTable_(ss, 'events').forEach(function (e) { if (e.status !== 'elvetett') ev[String(e.event_id)] = e; });
  (parts.elemzes.content.rokon_esemenyek || []).forEach(function (r) {
    var e = ev[String(r.event_id)];
    if (e) { r.cim = e.title_hu; r.datum = String(e.published); r.temakor = e.topic; } else r.torolt = true;
  });
  return parts;
}

/** args: {event_id}. A tárolt részek, a napi keret és az alapmodell. Nem hív modellt. */
function deepGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  return { event_id: ev.event_id, parts: deepResolve_(ss, deepLatest_(ss, ev.event_id, V)), quota: deepQuota_(ss, s, ev.event_id),
           defaultModel: cfgVal_(ss, 'MODEL_DEEPDIVE', 'claude-sonnet-5-5') };
}

function urlHost_(u) { return normUrl_(u).split('/')[0]; }

/** A web_search és web_fetch eredményekben ténylegesen szereplő URL-ek. */
function toolUrls_(body) {
  var seen = {}, fetched = {}, fetchedList = [];
  (body.content || []).forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      b.content.forEach(function (r) { if (r.url) seen[normUrl_(r.url)] = true; });
    }
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url && b.content.type !== 'web_fetch_tool_error') {
      fetched[normUrl_(b.content.url)] = true; seen[normUrl_(b.content.url)] = true; fetchedList.push(b.content.url);
    }
  });
  return { seen: seen, fetched: fetched, fetchedList: fetchedList };
}

/** Csonka (max_tokens miatt félbeszakadt) fordításból a teljes bekezdések kimentése. */
function salvageParagraphs_(text) {
  var out = [], re = /\{\s*"alcim"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"szoveg"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g, m;
  while ((m = re.exec(String(text || ''))) !== null) {
    try { out.push({ alcim: JSON.parse('"' + m[1] + '"'), szoveg: JSON.parse('"' + m[2] + '"') }); } catch (e) {}
  }
  var field = function (k) { var x = String(text || '').match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"')); try { return x ? JSON.parse('"' + x[1] + '"') : ''; } catch (e) { return ''; } };
  return { bekezdesek: out, eredeti_cim: field('eredeti_cim'), cim_hu: field('cim_hu'), eredeti_nyelv: field('eredeti_nyelv'),
           szerzo: field('szerzo'), megjelenes: field('megjelenes') };
}

/**
 * args: {event_id, mode: 'kivonat'|'teljes', model, refresh}
 * A fő forrást a modell a web_fetch eszközzel kéri le. Ha a lekérés nem sikerült, a fordítás üres marad (nincs pótlás).
 */
function deepTranslate_(token, a) {
  var s = requireSession_(token);
  var mode = a.mode === 'teljes' ? 'teljes' : 'kivonat';
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  if (!a.refresh) {
    var lt = deepLatest_(ss, ev.event_id, V);
    if (lt[mode]) return { part: mode, result: lt[mode], quota: deepQuota_(ss, s, ev.event_id) };
    // Ha a másik mód lekérése már kiderítette, hogy a cikk nem érhető el, nem fizetünk újra ugyanezért.
    var other = lt[mode === 'teljes' ? 'kivonat' : 'teljes'];
    if (other && other.content && other.content.lekeres_ok === false) {
      return { part: mode, result: other, quota: deepQuota_(ss, s, ev.event_id), unavailable: true };
    }
  }
  deepCheckStart_(ss, s, ev.event_id, a.refresh);
  var cfg = config_(ss);
  var model = pickModel_(a.model, cfg.MODEL_DEEPDIVE, s);
  var pr = renderPrompt_(ss, 'dd_translate', { teljes: mode === 'teljes' ? 'igen' : '', kivonat: mode === 'kivonat' ? 'igen' : '' });
  var user = JSON.stringify({ url: ev.url, esemeny_cime: ev.title, forras_nev: ev.source_name, megjelenes: ev.published,
                              kert_mod: mode === 'teljes' ? 'teljes fordítás' : 'részletes kivonat' });
  var res = callClaudeRaw_(ss, s.u, 'melyfuras:' + mode, {
    model: model,
    max_tokens: mode === 'teljes' ? Math.max(Number(cfg.MAX_TOKENS_TRANSLATE || 0), 12000) : 7000,
    system: pr.system,
    messages: [{ role: 'user', content: user }],
    tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 2, max_content_tokens: mode === 'teljes' ? 16000 : 10000 }]
  });
  var tu = toolUrls_(res.body);
  var host = urlHost_(ev.url);
  var okFetch = tu.fetchedList.filter(function (u) { return urlHost_(u) === host; });
  var c = parseJsonLoose_(res.text);
  if (!c && res.stop === 'max_tokens') {
    c = salvageParagraphs_(res.text);
    if (!c.bekezdesek.length) c = null;
    else { c.lekeres_ok = true; c.csonka = true; c.megjegyzes = 'A fordítás a kimeneti keret (MAX_TOKENS_TRANSLATE) miatt a ' + c.bekezdesek.length + '. bekezdésnél megszakadt.'; }
  }
  if (!c) throw new Error('A ' + (mode === 'teljes' ? 'fordítás' : 'kivonat') + ' nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  c.bekezdesek = (Array.isArray(c.bekezdesek) ? c.bekezdesek : []).filter(function (b) { return b && b.szoveg; })
    .map(function (b) { return { alcim: String(b.alcim || ''), szoveg: String(b.szoveg) }; });
  if (!okFetch.length) {
    c.lekeres_ok = false;
    c.bekezdesek = [];
    c.megjegyzes = c.megjegyzes || 'A cikk teljes szövege nem volt lekérhető (fizetőfal, tiltás vagy hibaoldal).';
  }
  if (c.lekeres_ok === false) c.bekezdesek = [];
  if (c.lekeres_ok !== false && !c.bekezdesek.length) { c.lekeres_ok = false; c.megjegyzes = c.megjegyzes || 'A lekért oldalon nem volt feldolgozható cikkszöveg.'; }
  c.mod = mode;
  c.lekert_url = okFetch[0] || '';
  if (res.stop === 'max_tokens' && !c.csonka) { c.csonka = true; c.megjegyzes = (c.megjegyzes ? c.megjegyzes + ' ' : '') + 'A fordítás a kimeneti keret miatt csonka lehet.'; }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var out;
  try {
    out = deepStore_(ss, ev.event_id, mode, s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, c);
  } finally {
    lock.releaseLock();
  }
  return { part: mode, result: out, quota: deepQuota_(ss, s, ev.event_id) };
}

/**
 * args: {event_id, model, refresh}
 * Kapcsolódó források webkereséssel és háttérelemzés. Csak a keresési vagy lekérési eredményekben ténylegesen
 * szereplő (vagy az eseményrekordban már tárolt) URL maradhat meg; a hivatkozási sorszámokat a szűrés után újraszámozzuk.
 */
function deepAnalyze_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  if (!a.refresh) {
    var have = deepResolve_(ss, deepLatest_(ss, ev.event_id, V)).elemzes;
    if (have) return { part: 'elemzes', result: have, quota: deepQuota_(ss, s, ev.event_id) };
  }
  deepCheckStart_(ss, s, ev.event_id, a.refresh);
  var cfg = config_(ss);
  var model = pickModel_(a.model, cfg.MODEL_DEEPDIVE, s);
  var maxSources = Math.max(2, Math.min(12, Number(cfg.DD_MAX_SOURCES || 8)));
  var pr = renderPrompt_(ss, 'dd_analysis', { maxSources: String(maxSources) });
  var tn = {}; TOPICS.forEach(function (t) { tn[t.id] = t.name; });
  var runMapDA = batchInfo_(ss).runMap;
  var others = readTable_(ss, 'events').filter(function (x) {
    if (x.status === 'elvetett' || String(x.event_id) === String(ev.event_id)) return false;
    var pe = parseEvent_(x); pe.batch_id = runMapDA[pe.run_id] || pe.batch_id;
    return V.event(pe);
  })
    .sort(function (x, y) { return String(x.published) < String(y.published) ? 1 : -1; }).slice(0, 80);
  var user = JSON.stringify({
    mai_datum: todayStr_(),
    esemeny: { cim: ev.title, datum: ev.published, temakor: tn[ev.topic] || ev.topic, foldrajz: ev.geo, osszefoglalo: ev.summary,
               miert_fontos: ev.why, erintett_kor: ev.segment, begyuruzes: ev.spillover || '',
               fo_forras: { url: ev.url, forras_nev: ev.source_name, szint: ev.tier },
               mar_ismert_tovabbi_forrasok: ev.extra_sources },
    adatbazis_esemenyei: others.map(function (x) { return { event_id: String(x.event_id), datum: String(x.published), temakor: tn[x.topic] || x.topic, cim: x.title_hu }; })
  });
  var res = callClaudeRaw_(ss, s.u, 'melyfuras:elemzes', {
    model: model,
    max_tokens: Math.max(Number(cfg.MAX_TOKENS_GATHER || 0), 12000),
    system: pr.system,
    messages: [{ role: 'user', content: user }],
    tools: [
      { type: 'web_search_20250305', name: 'web_search', max_uses: Number(cfg.DD_MAX_SEARCH || 6) },
      { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: Number(cfg.DD_MAX_FETCH || 3), max_content_tokens: 6000 }
    ]
  });
  var c = parseJsonLoose_(res.text);
  if (!c || typeof c !== 'object') throw new Error('Az elemzés nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  var tu = toolUrls_(res.body);
  var allowed = {};
  Object.keys(tu.seen).forEach(function (k) { allowed[k] = true; });
  ev.extra_sources.forEach(function (x) { if (x && x.url) allowed[normUrl_(x.url)] = true; });
  var main = normUrl_(ev.url), used = {}, remap = { 0: 0 }, kept = [], rejected = [];
  (Array.isArray(c.kapcsolodo_forrasok) ? c.kapcsolodo_forrasok : []).forEach(function (k, i) {
    var u = k && normUrl_(k.url);
    if (!u) return;
    if (u === main || used[u]) { rejected.push({ url: k.url, ok: 'ismétlődő vagy a fő forrás' }); return; }
    if (!allowed[u]) { rejected.push({ url: k.url, ok: 'nem szerepelt a keresési eredményekben' }); return; }
    if (kept.length >= maxSources) return;
    used[u] = true;
    remap[i + 1] = kept.length + 1;
    kept.push({ url: k.url, forras_nev: String(k.forras_nev || urlHost_(k.url)), szint: ['A', 'B', 'C'].indexOf(k.szint) >= 0 ? k.szint : 'C',
      nyelv: String(k.nyelv || ''), datum: /^\d{4}-\d{2}-\d{2}$/.test(String(k.datum || '')) ? k.datum : '', cim_hu: String(k.cim_hu || ''),
      osszefoglalo: String(k.osszefoglalo || ''), viszony: DD_RELATIONS.indexOf(k.viszony) >= 0 ? k.viszony : 'hatter',
      mit_tesz_hozza: String(k.mit_tesz_hozza || ''), teljes_szoveg: !!tu.fetched[u] });
  });
  var fixRefs = function (arr, max) {
    return (Array.isArray(arr) ? arr : []).slice(0, max).map(function (x) {
      x = x || {};
      x.forrasok = (Array.isArray(x.forrasok) ? x.forrasok : []).map(function (n) { return remap[Number(n)]; })
        .filter(function (n, j, all) { return n !== undefined && all.indexOf(n) === j; });
      return x;
    });
  };
  var candIds = {};
  others.forEach(function (x) { candIds[String(x.event_id)] = true; });
  var out = {
    osszegzes: String(c.osszegzes || ''),
    kapcsolodo_forrasok: kept,
    idovonal: fixRefs(c.idovonal, 8).filter(function (x) { return x.esemeny; }).sort(function (x, y) { return String(x.datum) < String(y.datum) ? -1 : 1; }),
    szereplok: (Array.isArray(c.szereplok) ? c.szereplok : []).filter(function (x) { return x && x.nev; }).slice(0, 8),
    kulcsszamok: fixRefs(c.kulcsszamok, 6).filter(function (x) { return x.adat && x.ertek; }),
    eltero_allitasok: String(c.eltero_allitasok || ''),
    nyitott_kerdesek: (Array.isArray(c.nyitott_kerdesek) ? c.nyitott_kerdesek : []).map(String).slice(0, 4),
    kutatasi_valtozok: (Array.isArray(c.kutatasi_valtozok) ? c.kutatasi_valtozok : []).filter(function (x) { return x && x.valtozo; }).slice(0, 5),
    rokon_esemenyek: (Array.isArray(c.rokon_esemenyek) ? c.rokon_esemenyek : []).filter(function (x) { return x && candIds[String(x.event_id)]; })
      .slice(0, 5).map(function (x) { return { event_id: String(x.event_id), kapcsolat: String(x.kapcsolat || '') }; }),
    openalex_kifejezesek: (Array.isArray(c.openalex_kifejezesek) ? c.openalex_kifejezesek : []).map(String).filter(String).slice(0, 4),
    fo_forras_lekerve: !!tu.fetched[main],
    _kiszurt: rejected.length,
    _kiszurt_lista: rejected.slice(0, 10),
    _csonka: res.stop === 'max_tokens'
  };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var stored;
  try {
    stored = deepStore_(ss, ev.event_id, 'elemzes', s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, out);
  } finally {
    lock.releaseLock();
  }
  var parts = deepResolve_(ss, { elemzes: stored });
  return { part: 'elemzes', result: parts.elemzes, quota: deepQuota_(ss, s, ev.event_id) };
}

/**
 * args: {event_id, model, refresh}
 * Az elemzés angol keresőkifejezéseivel OpenAlex-jelöltek az elmúlt öt évből, majd AI-válogatás.
 * Csak létező OpenAlex-rekord kerülhet be.
 */
function deepOA_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  var latest = deepLatest_(ss, ev.event_id, V);
  if (!a.refresh && latest.tudomanyos) return { part: 'tudomanyos', result: latest.tudomanyos, quota: deepQuota_(ss, s, ev.event_id) };
  if (!latest.elemzes || !latest.elemzes.content) throw new Error('A tudományos cikkek kereséséhez előbb a mélyfúrás elemzésének kell elkészülnie.');
  deepCheckStart_(ss, s, ev.event_id, a.refresh);
  var cfg = config_(ss);
  var model = pickModel_(a.model, cfg.MODEL_DEEPDIVE, s);
  var queries = (latest.elemzes.content.openalex_kifejezesek || []).slice(0, 4);
  var t0 = Date.now(), cost = 0;
  if (!queries.length) {
    var pq = renderPrompt_(ss, 'oa_queries', { focus: ev.title });
    var q = callClaude_(ss, s.u, 'melyfuras:kifejezesek', 'claude-haiku-5-5', pq.system, pq.user, 600);
    cost += q.cost;
    var qp = parseJsonLoose_(q.text);
    queries = (qp && qp.lekerdezesek ? qp.lekerdezesek : []).slice(0, 4).map(String);
    if (!queries.length) throw new Error('Nem sikerült keresőkifejezést készíteni a tudományos kereséshez.');
  }
  var oaKey = oaKeyFor_();
  var today = todayStr_();
  var sel = 'id,doi,display_name,publication_date,primary_location,authorships,cited_by_count,abstract_inverted_index,type';
  var reqs = queries.map(function (qq) {
    var filter = 'from_publication_date:' + shiftDate_(today, -1826) + ',to_publication_date:' + today + ',type:article|review|preprint';
    return { url: 'https://api.openalex.org/works?search=' + encodeURIComponent(qq) +
      '&filter=' + encodeURIComponent(filter) + '&sort=' + encodeURIComponent('relevance_score:desc') +
      '&per_page=10&select=' + encodeURIComponent(sel) + (oaKey ? '&api_key=' + encodeURIComponent(oaKey) : ''),
      muteHttpExceptions: true };
  });
  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};
  resps.forEach(function (r, i) {
    if (r.getResponseCode() !== 200) { errors.push(queries[i] + ': HTTP ' + r.getResponseCode()); return; }
    (safeJson_(r.getContentText(), {}).results || []).forEach(function (w) {
      var id = String(w.id || '').replace('https://openalex.org/', '');
      if (!id || seenId[id] || !w.display_name) return;
      seenId[id] = true;
      var pl = w.primary_location || {};
      var doiUrl = w.doi ? (/^https?:/i.test(w.doi) ? w.doi : 'https://doi.org/' + w.doi) : '';
      cand.push({ id: id, url: doiUrl || pl.landing_page_url || ('https://openalex.org/' + id), title: w.display_name,
        date: String(w.publication_date || '').slice(0, 10), type: w.type, venue: (pl.source && pl.source.display_name) || '',
        authors: (w.authorships || []).map(function (x) { return x.author && x.author.display_name; }).filter(String),
        cited: w.cited_by_count || 0, abstract: invertedAbstract_(w.abstract_inverted_index).slice(0, 1100) });
    });
  });
  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());
  cand = cand.slice(0, 30);
  var maxPick = Math.max(1, Math.min(8, Number(cfg.DD_OA_MAX_PICK || 5)));
  var ps = renderPrompt_(ss, 'dd_oa', { maxPick: String(maxPick) });
  var picks = [];
  if (cand.length) {
    var user = JSON.stringify({ esemeny: { cim: ev.title, osszefoglalo: ev.summary, miert_fontos: ev.why, erintett_kor: ev.segment },
      jeloltek: cand.map(function (c) { return { id: c.id, cim: c.title, datum: c.date, tipus: c.type, folyoirat: c.venue, szerzok: c.authors.slice(0, 4), hivatkozasok: c.cited, absztrakt: c.abstract || 'nincs' }; }) });
    var res = callClaude_(ss, s.u, 'melyfuras:tudomanyos', model, ps.system, user, 6000);
    cost += res.cost;
    var parsed = parseJsonLoose_(res.text);
    if (!parsed) throw new Error('A tudományos cikkek válogatása nem a várt szerkezetben érkezett. Próbáld újra.');
    var byId = {}; cand.forEach(function (c) { byId[c.id] = c; });
    var taken = {};
    picks = (parsed.valogatas || []).filter(function (p) { return p && byId[p.id] && !taken[p.id] && (taken[p.id] = true); }).slice(0, maxPick).map(function (p) {
      var c = byId[p.id];
      var au = c.authors.length ? c.authors[0].split(' ').slice(-1)[0] + (c.authors.length > 1 ? ' et al.' : '') : 'Szerző nélkül';
      return { id: c.id, url: c.url, openalex: 'https://openalex.org/' + c.id, eredeti_cim: c.title, cim_hu: String(p.cim_hu || c.title),
               hivatkozas: au + ' (' + c.date.slice(0, 4) + ')' + (c.venue ? ', ' + c.venue : ''), hivatkozasok: c.cited, absztrakt: !!c.abstract,
               osszefoglalo: String(p.osszefoglalo || ''), kapcsolat: String(p.kapcsolat || ''),
               jelentoseg: Math.max(1, Math.min(5, Math.round(Number(p.jelentoseg) || 2))) };
    });
  }
  var content = { kifejezesek: queries, jeloltek: cand.length, hibas_lekerdezes: errors.length, valogatas: picks };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var stored;
  try {
    stored = deepStore_(ss, ev.event_id, 'tudomanyos', s, { model: model, prompt_ver: ps.version, cost: Math.round(cost * 1e5) / 1e5, ms: Date.now() - t0 }, content);
  } finally {
    lock.releaseLock();
  }
  return { part: 'tudomanyos', result: stored, quota: deepQuota_(ss, s, ev.event_id) };
}

/* =========================================================================
 * Admin
 * ========================================================================= */

function getAdminInfo_(token) {
  requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var cfg = config_(ss);
  return { dbUrl: ss.getUrl(), costToday: costToday_(ss), version: APP_VERSION,
           openalexKeySet: !!PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY'),
           feedbackUsers: feedbackUsersOn_(cfg) };
}

/**
 * Admin napló szerveroldali lapozással, rendezéssel és szűréssel.
 * args: {table: 'runs'|'calls'|'feedback', offset, limit, sort: {col, dir}, f: {from, to, q, err, <facet>: érték}}
 */
var LOG_DEF = {
  runs: { sheet: 'runs', ts: 'started_at', facets: ['user', 'topic', 'geo'],
          num: ['days', 'added', 'rejected', 'cost_usd', 'ms'],
          cols: ['started_at', 'user', 'topic', 'days', 'geo', 'focus', 'added', 'rejected', 'cost_usd', 'ms', 'note', 'prompt_ver', 'run_id', 'batch_id'],
          isErr: function (r) { return /feldolgozhatatlan|hib|max_tokens|pause/i.test(String(r.note || '')); } },
  calls: { sheet: 'api_calls', ts: 'ts', facets: ['user', 'key', 'purpose', 'model'],
           num: ['input_tokens', 'output_tokens', 'cost_usd', 'ms'],
           cols: ['ts', 'user', 'key', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error'],
           isErr: function (r) { return !(r.ok === true || String(r.ok).toUpperCase() === 'TRUE'); } },
  feedback: { sheet: 'feedback', ts: 'ts', facets: ['user', 'target_type', 'rating', 'prompt_key'],
              num: [],
              cols: ['ts', 'user', 'target_type', 'target_id', 'target_label', 'rating', 'tags', 'comment', 'prompt_key', 'prompt_ver', 'feedback_id'],
              isErr: function (r) { return r.rating === 'gyenge'; } }
};

function adminLog_(token, a) {
  requireAdmin_(token);
  var def = LOG_DEF[a.table];
  if (!def) throw new Error('Ismeretlen napló.');
  var ss = db_();
  ensureSchema_(ss);
  var rows = readTable_(ss, def.sheet);
  if (a.table === 'feedback') {
    var labels = targetLabels_(ss);
    rows.forEach(function (r) { r.target_label = labels[r.target_type + ':' + r.target_id] || ''; });
  }
  rows.forEach(function (r, i) { r._i = i; });
  var all = rows.length;
  var facets = {};
  def.facets.forEach(function (k) {
    var seen = {};
    rows.forEach(function (r) { var v = String(r[k] == null ? '' : r[k]); if (v !== '') seen[v] = (seen[v] || 0) + 1; });
    facets[k] = Object.keys(seen).sort().map(function (v) { return { v: v, n: seen[v] }; });
  });
  var f = a.f || {};
  var q = String(f.q || '').trim().toLowerCase();
  var from = String(f.from || ''), to = String(f.to || '');
  rows = rows.filter(function (r) {
    var ts = String(r[def.ts] || '');
    if (from && ts.slice(0, 10) < from) return false;
    if (to && ts.slice(0, 10) > to) return false;
    for (var i = 0; i < def.facets.length; i++) {
      var k = def.facets[i];
      if (f[k] && String(r[k]) !== String(f[k])) return false;
    }
    if (f.err && !def.isErr(r)) return false;
    if (q && def.cols.map(function (c) { return String(r[c] == null ? '' : r[c]); }).join(' ').toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  var sort = a.sort || {};
  var col = def.cols.indexOf(sort.col) >= 0 ? sort.col : def.ts;
  var dir = sort.dir === 'asc' ? 1 : -1;
  var isNum = def.num.indexOf(col) >= 0;
  rows.sort(function (x, y) {
    var u = x[col], v = y[col];
    if (isNum) { u = Number(u || 0); v = Number(v || 0); } else { u = String(u == null ? '' : u).toLowerCase(); v = String(v == null ? '' : v).toLowerCase(); }
    if (u < v) return -dir;
    if (u > v) return dir;
    if (col === def.ts) return dir === 1 ? x._i - y._i : y._i - x._i;
    var tx = String(x[def.ts] || ''), ty = String(y[def.ts] || '');
    if (tx !== ty) return tx < ty ? 1 : -1;
    return y._i - x._i;
  });
  var offset = Math.max(0, Math.round(Number(a.offset) || 0));
  var limit = Math.max(1, Math.min(50, Math.round(Number(a.limit) || 10)));
  var cost = 0, err = 0;
  rows.forEach(function (r) { cost += Number(r.cost_usd || 0); if (def.isErr(r)) err++; });
  return {
    rows: rows.slice(offset, offset + limit).map(function (r) { var o = {}; def.cols.forEach(function (c) { o[c] = r[c]; }); o._err = def.isErr(r); return o; }),
    total: rows.length, all: all, offset: offset, limit: limit, sort: { col: col, dir: dir === 1 ? 'asc' : 'desc' },
    sum: { cost: Math.round(cost * 1e4) / 1e4, err: err }, facets: facets
  };
}

function listUsers_(token) {
  requireAdmin_(token);
  return readTable_(db_(), 'users').map(function (u) {
    var isUser = u.role !== 'admin';
    var lim = isUser ? serverKeyLimit_(db_(), u.username) : null;
    return { username: u.username, display_name: u.display_name, role: u.role, active: u.active === true || String(u.active).toUpperCase() === 'TRUE', created_at: u.created_at,
             server_key: isUser && (u.server_key === true || String(u.server_key).toUpperCase() === 'TRUE'),
             daily_usd: isUser && u.daily_usd !== '' && u.daily_usd !== undefined ? Number(u.daily_usd) : null,
             limit_usd: lim ? lim.limit : null, used_usd: lim ? lim.used : null };
  });
}

/** Admin: a felhasználó szerverkulcs-engedélyének és napi keretének beállítása. args: {username, on, daily_usd ('' = alapértelmezett)}. */
function setUserKey_(token, a) {
  requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var u = findUser_(a.username);
  if (!u) throw new Error('A felhasználó nem található.');
  if (u.role === 'admin') throw new Error('Az adminnak nincs szükség engedélyre, ő a szerver kulcsát használja.');
  var usd = '';
  if (a.daily_usd !== '' && a.daily_usd !== null && a.daily_usd !== undefined) {
    usd = Number(a.daily_usd);
    if (!isFinite(usd) || usd < 0 || usd > 1000) throw new Error('A napi keret 0 és 1000 USD közötti szám legyen.');
  }
  var sh = ss.getSheetByName('users');
  var values = sh.getDataRange().getValues();
  var head = values[0], ci = head.indexOf('username'), ki = head.indexOf('server_key'), di = head.indexOf('daily_usd');
  if (ki < 0 || di < 0) throw new Error('A users tábla fejléce még nem frissült. Töltsd újra az oldalt.');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]).toLowerCase() === String(u.username).toLowerCase()) {
      sh.getRange(i + 1, ki + 1).setValue(a.on === true);
      sh.getRange(i + 1, di + 1).setValue(usd);
      return listUsers_(token);
    }
  }
  throw new Error('A felhasználó nem található.');
}

/** A users lap egy felhasználójának sora: {sh, row (1-alapú), head}. */
function userRow_(ss, username) {
  var sh = ss.getSheetByName('users');
  var values = sh.getDataRange().getValues();
  var head = values[0], ci = head.indexOf('username');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]).toLowerCase() === String(username || '').toLowerCase().trim()) return { sh: sh, row: i + 1, head: head };
  }
  return null;
}

/** Admin által kezelhető (nem admin) felhasználó, különben hiba. */
function managedUser_(token, username) {
  var s = requireAdmin_(token);
  var u = findUser_(username);
  if (!u) throw new Error('A felhasználó nem található.');
  if (u.role === 'admin') throw new Error('Admin fiókon ez a művelet nem végezhető.');
  if (String(u.username).toLowerCase() === String(s.u).toLowerCase()) throw new Error('Saját fiókon ez a művelet nem végezhető.');
  return u;
}

/** Admin: felhasználó letiltása vagy visszakapcsolása. Az anyagai megmaradnak. args: {username, active}. */
function setUserActive_(token, a) {
  var u = managedUser_(token, a.username);
  var ur = userRow_(db_(), u.username);
  var ai = ur.head.indexOf('active');
  if (ai < 0) throw new Error('A users tábla fejléce nem megfelelő.');
  var on = a.active === true;
  ur.sh.getRange(ur.row, ai + 1).setValue(on);
  var cache = CacheService.getScriptCache(), key = 'off_' + String(u.username).toLowerCase();
  if (on) cache.remove(key); else cache.put(key, '1', SESSION_TTL_SEC);
  return listUsers_(token);
}

/** Admin: új kezdő jelszó beállítása. args: {username, password}. A hibás belépések számlálója is nullázódik. */
function resetUserPassword_(token, a) {
  var u = managedUser_(token, a.username);
  validatePassword_(a.password);
  var ur = userRow_(db_(), u.username);
  var si = ur.head.indexOf('salt'), hi = ur.head.indexOf('pw_hash');
  var salt = Utilities.getUuid();
  ur.sh.getRange(ur.row, si + 1).setValue(salt);
  ur.sh.getRange(ur.row, hi + 1).setValue(hashPassword_(a.password, salt));
  CacheService.getScriptCache().remove('fail_' + String(u.username).toLowerCase());
  return { ok: true, users: listUsers_(token) };
}

/** Táblasorok törlése feltétel szerint, összefüggő szakaszonként (gyors a valódi táblázatban is). Visszaadja a törölt sorok számát. */
function deleteRowsWhere_(ss, name, pred) {
  var sh = ss.getSheetByName(name);
  if (!sh) return 0;
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return 0;
  var head = values[0], ranges = [], total = 0;
  for (var i = values.length - 1; i >= 1; i--) {
    var o = {};
    head.forEach(function (h, j) { o[h] = values[i][j]; });
    if (!pred(o)) continue;
    total++;
    var last = ranges[ranges.length - 1];
    if (last && last.start === i + 2) { last.start = i + 1; last.count++; } else ranges.push({ start: i + 1, count: 1 });
  }
  ranges.forEach(function (r) { sh.deleteRows(r.start, r.count); });
  return total;
}

/** Felhasználó tulajdonában lévő adatok: tábla -> a felhasználót azonosító oszlop(ok). Az api_calls (költségnapló) megmarad. */
var USER_DATA_COLS = {
  events: ['owner'], runs: ['user'], briefs: ['created_by'], feedback: ['user'], deepdives: ['created_by'],
  scenarios: ['created_by'], sc_parts: ['created_by'], rbriefs: ['created_by'], rb_parts: ['created_by'],
  templates: ['owner'], news: ['owner'], newsruns: ['owner'], feed: ['owner'], feedruns: ['owner'], feedsched: ['owner'],
  sci: ['owner'], sciruns: ['owner'], analyses: ['owner'], plans: ['owner'], plan_parts: ['owner'], dives: ['owner'],
  shares: ['by', 'to_user']
};

/**
 * Admin: felhasználó VÉGLEGES törlése az összes anyagával. args: {username, confirm} (confirm = a felhasználónév).
 * Nem visszavonható. A költségnapló (api_calls) a költségkövetés miatt megmarad.
 */
function deleteUser_(token, a) {
  var u = managedUser_(token, a.username);
  if (String(a.confirm || '').toLowerCase().trim() !== String(u.username).toLowerCase()) throw new Error('A törléshez meg kell erősíteni a felhasználónevet.');
  var ss = db_(), name = String(u.username).toLowerCase(), removed = {};
  Object.keys(USER_DATA_COLS).forEach(function (t) {
    var cols = USER_DATA_COLS[t];
    var n = deleteRowsWhere_(ss, t, function (r) { return cols.some(function (c) { return String(r[c] || '').toLowerCase() === name; }); });
    if (n) removed[t] = n;
  });
  var ur = userRow_(ss, u.username);
  ur.sh.deleteRows(ur.row, 1);
  CacheService.getScriptCache().put('off_' + name, '1', SESSION_TTL_SEC);
  return { removed: removed, users: listUsers_(token) };
}

function addUser_(token, form) {
  requireAdmin_(token);
  if (ROLES.indexOf(form.role) < 0) throw new Error('Ismeretlen szerepkör.');
  validateUsername_(form.username);
  validatePassword_(form.password);
  if (findUser_(form.username)) throw new Error('Ez a felhasználónév már foglalt.');
  createUser_(db_(), form.username, form.display_name || form.username, form.role, form.password);
  return listUsers_(token);
}

function testApi_(token) {
  var s = requireAdmin_(token);
  var ss = db_();
  var cfg = config_(ss);
  var res = callClaude_(ss, s.u, 'kapcsolatproba', cfg.MODEL_FAST || 'claude-haiku-5-5', 'Válaszolj egyetlen szóval.', 'Írd le: rendben', 20);
  return { text: res.text, ms: res.ms, cost_usd: res.cost };
}

function setApiKey_(token, key) {
  requireAdmin_(token);
  if (!key || String(key).indexOf('sk-ant-') !== 0) throw new Error('Az API-kulcs formátuma nem megfelelő.');
  PropertiesService.getScriptProperties().setProperty('ANTHROPIC_API_KEY', String(key).trim());
  return true;
}

/* =========================================================================
 * Visszajelzés
 * ========================================================================= */

function feedbackUsersOn_(cfg) {
  return String(cfg.FEEDBACK_USERS || '').toLowerCase() === 'igen';
}

function setFeedbackUsers_(token, on) {
  requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  setCfg_(ss, 'FEEDBACK_USERS', on ? 'igen' : 'nem', 'A felhasználói (hallgatói) fiókok küldhetnek-e visszajelzést (igen/nem)');
  return { feedbackUsers: !!on };
}

/** A visszajelzés céljához tartozó prompt és promptverzió. Ha a cél nem létezik, hibát dob. */
function feedbackTarget_(ss, type, id) {
  if (type === 'esemeny') {
    var ev = readTable_(ss, 'events').filter(function (x) { return String(x.event_id) === id; })[0];
    if (!ev) throw new Error('Az esemény nem található.');
    var run = readTable_(ss, 'runs').filter(function (r) { return r.run_id === ev.run_id; })[0] || {};
    return { key: ev.collected_by === 'openalex' ? 'oa_select' : 'gather', ver: run.prompt_ver === undefined ? '' : run.prompt_ver };
  }
  if (type === 'futas') {
    var r1 = readTable_(ss, 'runs').filter(function (r) { return String(r.run_id) === id; })[0];
    if (!r1) throw new Error('A gyűjtési futás nem található.');
    return { key: r1.topic === 'OA' ? 'oa_select' : 'gather', ver: r1.prompt_ver };
  }
  if (type === 'kor') {
    var bi = batchInfo_(ss), b = bi.map[id];
    if (!b) throw new Error('A gyűjtési kör nem található.');
    var runs = readTable_(ss, 'runs').filter(function (r) { return b.runs.indexOf(r.run_id) >= 0 && r.topic !== 'OA'; });
    return { key: 'gather', ver: runs.length ? runs[0].prompt_ver : '' };
  }
  if (type === 'briefing') {
    var br = readTable_(ss, 'briefs').filter(function (x) { return String(x.brief_id) === id; })[0];
    if (!br) throw new Error('A briefing nem található.');
    return { key: 'brief', ver: br.prompt_ver };
  }
  if (type === 'melyfuras' || type === 'forditas') {
    var dd = deepLatest_(ss, id, REQ.sess ? visibility_(ss, REQ.sess, '') : null);
    var part = type === 'melyfuras' ? dd.elemzes : (dd.teljes || dd.kivonat);
    if (!part) throw new Error(type === 'melyfuras' ? 'Ehhez az eseményhez még nincs mélyfúrás.' : 'Ehhez az eseményhez még nincs fordítás.');
    return { key: type === 'melyfuras' ? 'dd_analysis' : 'dd_translate', ver: part.prompt_ver };
  }
  throw new Error('Ismeretlen visszajelzési cél.');
}

/**
 * args: {target_type, target_id, rating: 'jo'|'reszben'|'gyenge', tags: [string], comment}
 * Egy felhasználó egy célra egy visszajelzést tart fenn: az újabb felülírja a korábbit.
 */
function saveFeedback_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  if (s.r !== 'admin' && !feedbackUsersOn_(config_(ss))) throw new Error('A visszajelzés küldése jelenleg nincs engedélyezve.');
  var type = String(a.target_type || ''), id = String(a.target_id || '').slice(0, 60);
  if (FEEDBACK_TYPES.indexOf(type) < 0) throw new Error('Ismeretlen visszajelzési cél.');
  if (type === 'futas' && s.r !== 'admin') throw new Error('Gyűjtési futásra csak admin küldhet visszajelzést.');
  if (RATINGS.indexOf(a.rating) < 0) throw new Error('Válassz értékelést.');
  var tags = (Array.isArray(a.tags) ? a.tags : []).map(function (t) { return String(t).slice(0, 60).replace(/[;\n]/g, ' ').trim(); }).filter(String).slice(0, 10);
  var comment = String(a.comment || '').slice(0, 1500).trim();
  var tg = feedbackTarget_(ss, type, id);
  var row = { feedback_id: 'F' + Date.now() + Math.floor(Math.random() * 100), ts: nowStr_(), user: s.u, target_type: type, target_id: id,
              prompt_key: tg.key, prompt_ver: tg.ver === undefined ? '' : tg.ver, rating: a.rating, tags: tags.join('; '), comment: comment };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('feedback');
    var values = sh.getDataRange().getValues();
    var head = SCHEMA.feedback;
    for (var i = 1; i < values.length; i++) {
      var r = values[i];
      if (r[head.indexOf('user')] === s.u && r[head.indexOf('target_type')] === type && String(r[head.indexOf('target_id')]) === id) {
        row.feedback_id = r[head.indexOf('feedback_id')];
        sh.getRange(i + 1, 1, 1, head.length).setValues([head.map(function (h) { return row[h]; })]);
        return { saved: true, updated: true, rating: row.rating, prompt_key: tg.key };
      }
    }
    appendRow_(ss, 'feedback', row);
  } finally {
    lock.releaseLock();
  }
  return { saved: true, updated: false, rating: row.rating, prompt_key: tg.key };
}

/** Olvasható címke a visszajelzés céljához (admin naplóhoz és a finomhangoláshoz). */
function targetLabels_(ss) {
  var out = {};
  readTable_(ss, 'events').forEach(function (e) {
    out['esemeny:' + e.event_id] = e.title_hu;
    out['melyfuras:' + e.event_id] = 'Mélyfúrás: ' + e.title_hu;
    out['forditas:' + e.event_id] = 'Fordítás: ' + e.title_hu;
  });
  var tn = {}; TOPICS.forEach(function (t) { tn[t.id] = t.name; }); tn.OA = 'Tudományos cikkek (OpenAlex)';
  readTable_(ss, 'runs').forEach(function (r) { out['futas:' + r.run_id] = String(r.started_at).slice(0, 16) + ', ' + (tn[r.topic] || r.topic) + (r.focus ? ', fókusz: ' + r.focus : ''); });
  batchInfo_(ss).list.forEach(function (b) { out['kor:' + b.id] = String(b.started).slice(0, 16) + ', ' + b.topics.length + ' témakör' + (b.focus ? ', fókusz: ' + b.focus : ''); });
  readTable_(ss, 'briefs').forEach(function (b) { out['briefing:' + b.brief_id] = b.role + ', ' + b.company + ' (' + String(b.created_at).slice(0, 16) + ')'; });
  return out;
}

/* =========================================================================
 * Promptok: verziók, szerkesztés, tanult irányelvek
 * ========================================================================= */

function promptRows_(ss, key) {
  return readTable_(ss, 'prompts').filter(function (r) { return r.prompt_key === key; })
    .sort(function (a, b) { return Number(a.version) - Number(b.version); });
}

function defaultParts_(key) {
  var o = {};
  PROMPTS[key].parts.forEach(function (p) { o[p.id] = p.text; });
  return o;
}

/** Az aktív promptverzió. Ha még nincs mentett verzió, a gyári alapérték (0. verzió). */
function getPrompt_(ss, key) {
  var rows = promptRows_(ss, key);
  var act = rows.filter(function (r) { return r.active === true || String(r.active).toUpperCase() === 'TRUE'; }).pop();
  return rowToPrompt_(key, act);
}

function rowToPrompt_(key, row) {
  var dflt = defaultParts_(key);
  if (!row) return { version: 0, kind: 'gyari', parts: dflt, learned: '', learned_on: false, learned_at: '', created_at: '', created_by: '', note: 'Gyári alapérték' };
  var parts = safeJson_(row.parts_json, {});
  Object.keys(dflt).forEach(function (k) { if (parts[k] === undefined) parts[k] = dflt[k]; });
  return { version: Number(row.version), kind: row.kind, parts: parts, learned: String(row.learned || ''),
           learned_on: row.learned_on === true || String(row.learned_on).toUpperCase() === 'TRUE',
           learned_at: row.learned_at || '', created_at: row.created_at, created_by: row.created_by, note: row.note || '' };
}

function fillVars_(text, vars) {
  return String(text).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m; });
}

function learnedLines_(text) {
  return String(text || '').split(/\n+/).map(function (l) { return l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim(); }).filter(String);
}

/**
 * A prompt összeállítása: a részek sorrendben, a feltételes részek csak nem üres értéknél,
 * a tanult irányelvek (ha be vannak kapcsolva) a kimeneti formátum elé.
 */
function renderPrompt_(ss, key, vars) {
  var cur = getPrompt_(ss, key);
  return assemblePrompt_(key, cur, vars);
}

function assemblePrompt_(key, cur, vars) {
  var def = PROMPTS[key];
  var sys = [], usr = [], done = false;
  var lines = cur.learned_on ? learnedLines_(cur.learned) : [];
  function learned() {
    if (done) return;
    done = true;
    if (lines.length) sys.push(LEARNED_HEADER + '\n' + lines.map(function (l) { return '- ' + l; }).join('\n'));
  }
  def.parts.forEach(function (p) {
    if (p.cond && !String(vars[p.cond] || '').trim()) return;
    if (p.output) learned();
    var txt = fillVars_(cur.parts[p.id] !== undefined ? cur.parts[p.id] : p.text, vars);
    (p.role === 'user' ? usr : sys).push(txt);
  });
  learned();
  return { system: sys.join('\n'), user: usr.join('\n'), version: cur.version };
}

function promptsInfo_(token) {
  requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var fb = readTable_(ss, 'feedback');
  var props = readTable_(ss, 'proposals');
  return {
    models: MODELS,
    learnedMax: LEARNED_MAX,
    learnedHeader: LEARNED_HEADER,
    prompts: PROMPT_KEYS.map(function (key) {
      var def = PROMPTS[key];
      var cur = getPrompt_(ss, key);
      var rows = promptRows_(ss, key);
      var mine = fb.filter(function (f) { return f.prompt_key === key; });
      var since = cur.learned_at ? mine.filter(function (f) { return String(f.ts) > String(cur.learned_at); }).length : mine.length;
      var stat = { total: mine.length, jo: 0, reszben: 0, gyenge: 0, since: since, tags: {} };
      mine.forEach(function (f) {
        stat[f.rating] = (stat[f.rating] || 0) + 1;
        String(f.tags || '').split(';').map(function (t) { return t.trim(); }).filter(String).forEach(function (t) { stat.tags[t] = (stat.tags[t] || 0) + 1; });
      });
      return {
        key: key, name: def.name, where: def.where, vars: def.vars, sample: def.sample,
        parts: def.parts.map(function (p) {
          return { id: p.id, label: p.label, help: p.help || '', role: p.role, locked: !!p.locked, output: !!p.output,
                   cond: p.cond || '', req: p.req || [], dflt: p.text };
        }),
        active: cur,
        history: rows.map(function (r) {
          return { version: Number(r.version), kind: r.kind, created_at: r.created_at, created_by: r.created_by, note: r.note,
                   active: r.active === true || String(r.active).toUpperCase() === 'TRUE',
                   learned_on: r.learned_on === true || String(r.learned_on).toUpperCase() === 'TRUE' };
        }).reverse(),
        feedback: stat,
        proposals: props.filter(function (p) { return p.prompt_key === key; }).slice(-6).reverse().map(function (p) {
          return { proposal_id: p.proposal_id, created_at: p.created_at, created_by: p.created_by, base_version: p.base_version,
                   model: p.model, feedback_count: p.feedback_count, learned: p.learned, detail: safeJson_(p.detail_json, {}),
                   status: p.status, decided_at: p.decided_at, decided_by: p.decided_by, cost_usd: p.cost_usd };
        })
      };
    })
  };
}

/** Szöveges ellenőrzés: ismeretlen és hiányzó behelyettesítések, üres rész. */
function checkPart_(key, p, text) {
  var allowed = Object.keys(PROMPTS[key].vars);
  if (!text) throw new Error('A(z) "' + p.label + '" rész nem lehet üres.');
  var used = [];
  String(text).replace(/\{\{(\w+)\}\}/g, function (m, k) { used.push(k); return m; });
  used.forEach(function (k) {
    if (allowed.indexOf(k) < 0) throw new Error('A(z) "' + p.label + '" részben ismeretlen behelyettesítés: {{' + k + '}}. Használható: ' + (allowed.length ? allowed.map(function (a) { return '{{' + a + '}}'; }).join(', ') : 'nincs') + '.');
  });
  (p.req || []).forEach(function (k) {
    if (used.indexOf(k) < 0) throw new Error('A(z) "' + p.label + '" részből hiányzik a kötelező {{' + k + '}} jelölés.');
  });
}

function checkLearned_(text) {
  var lines = learnedLines_(text);
  if (lines.length > LEARNED_MAX) throw new Error('Legfeljebb ' + LEARNED_MAX + ' tanult irányelv lehet (most ' + lines.length + ').');
  lines.forEach(function (l) {
    if (l.length > 400) throw new Error('Egy irányelv legfeljebb 400 karakter lehet.');
    if (/\{\{/.test(l)) throw new Error('A tanult irányelvekben nem lehet {{...}} jelölés.');
  });
  return lines.join('\n');
}

function writePromptVersion_(ss, key, obj, s) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('prompts');
    var values = sh.getDataRange().getValues();
    var head = SCHEMA.prompts;
    var ki = head.indexOf('prompt_key'), ai = head.indexOf('active'), vi = head.indexOf('version');
    var maxV = 0;
    for (var i = 1; i < values.length; i++) {
      if (values[i][ki] !== key) continue;
      maxV = Math.max(maxV, Number(values[i][vi]) || 0);
      if (values[i][ai] === true || String(values[i][ai]).toUpperCase() === 'TRUE') sh.getRange(i + 1, ai + 1).setValue(false);
    }
    var row = { prompt_key: key, version: maxV + 1, kind: obj.kind, parts_json: JSON.stringify(obj.parts), learned: obj.learned || '',
                learned_on: !!obj.learned_on, learned_at: obj.learned_at || '', active: true, created_at: nowStr_(), created_by: s.u,
                note: String(obj.note || '').slice(0, 300) };
    appendRow_(ss, 'prompts', row);
    return row.version;
  } finally {
    lock.releaseLock();
  }
}

/**
 * args: {key, parts: {id: szöveg}, learned, learned_on, note, unlock}
 * Minden mentés új verzió. A zárolt rész csak unlock: true mellett változhat.
 */
function savePrompt_(token, a) {
  var s = requireAdmin_(token);
  var key = String(a.key || '');
  var def = PROMPTS[key];
  if (!def) throw new Error('Ismeretlen prompt.');
  var ss = db_();
  ensureSchema_(ss);
  var cur = getPrompt_(ss, key);
  var inParts = a.parts || {};
  var parts = {}, changed = false;
  def.parts.forEach(function (p) {
    var v = inParts[p.id] !== undefined ? inParts[p.id] : cur.parts[p.id];
    v = String(v == null ? '' : v).replace(/\r/g, '').trim();
    if (p.locked && v !== cur.parts[p.id] && !a.unlock) throw new Error('A(z) "' + p.label + '" rész zárolt. Szerkesztéshez kapcsold be a feloldást.');
    checkPart_(key, p, v);
    if (v !== cur.parts[p.id]) changed = true;
    parts[p.id] = v;
  });
  var learned = a.learned !== undefined ? checkLearned_(a.learned) : cur.learned;
  var learnedOn = a.learned_on !== undefined ? !!a.learned_on : cur.learned_on;
  var learnedChanged = learned !== cur.learned || learnedOn !== cur.learned_on;
  if (!changed && !learnedChanged) throw new Error('Nincs változás az aktív verzióhoz képest.');
  var v = writePromptVersion_(ss, key, { kind: 'kezi', parts: parts, learned: learned, learned_on: learnedOn,
    learned_at: learned !== cur.learned ? nowStr_() : cur.learned_at, note: a.note || '' }, s);
  return { saved: v, info: promptsInfo_(token) };
}

/** args: {key, version}. A 0. verzió a gyári alapérték (tanult irányelvek nélkül). Visszaállítás = új verzió a régi tartalommal. */
function restorePrompt_(token, a) {
  var s = requireAdmin_(token);
  var key = String(a.key || '');
  if (!PROMPTS[key]) throw new Error('Ismeretlen prompt.');
  var ss = db_();
  ensureSchema_(ss);
  var ver = Math.round(Number(a.version));
  var src;
  if (ver === 0) src = rowToPrompt_(key, null);
  else {
    var row = promptRows_(ss, key).filter(function (r) { return Number(r.version) === ver; })[0];
    if (!row) throw new Error('A verzió nem található.');
    src = rowToPrompt_(key, row);
  }
  var cur = getPrompt_(ss, key);
  var v = writePromptVersion_(ss, key, { kind: ver === 0 ? 'gyari' : 'visszaallitas', parts: src.parts, learned: src.learned,
    learned_on: src.learned_on, learned_at: src.learned !== cur.learned ? nowStr_() : cur.learned_at,
    note: (ver === 0 ? 'Gyári alapérték visszaállítva' : 'Visszaállítva: ' + ver + '. verzió') + (a.note ? '. ' + a.note : '') }, s);
  return { saved: v, info: promptsInfo_(token) };
}

/** A visszajelzések rövid, modellnek szóló kivonata a cél tartalmával együtt. */
function feedbackDigest_(ss, key, limit) {
  var fb = readTable_(ss, 'feedback').filter(function (f) { return f.prompt_key === key; })
    .sort(function (a, b) { return String(a.ts) < String(b.ts) ? 1 : -1; }).slice(0, limit);
  if (!fb.length) return [];
  var ev = {}, runs = {}, br = {};
  readTable_(ss, 'events').forEach(function (e) { ev[e.event_id] = e; });
  readTable_(ss, 'runs').forEach(function (r) { runs[r.run_id] = r; });
  var bmap = batchInfo_(ss).map;
  readTable_(ss, 'briefs').forEach(function (b) { br[b.brief_id] = b; });
  var tn = {}; TOPICS.forEach(function (t) { tn[t.id] = t.name; }); tn.OA = 'Tudományos cikkek (OpenAlex)';
  return fb.map(function (f) {
    var ctx = {};
    if (f.target_type === 'esemeny' && ev[f.target_id]) {
      var e = ev[f.target_id];
      ctx = { cim: e.title_hu, osszefoglalo: e.summary_hu, miert_fontos: e.why_hu, forras: e.source_name, szint: e.tier,
              temakor: tn[e.topic] || e.topic, foldrajz: e.geo, jelentoseg: e.significance, datum: String(e.published),
              teljes_szoveg: String(e.fulltext_ok).toUpperCase() === 'TRUE' || e.fulltext_ok === true };
    } else if (f.target_type === 'futas' && runs[f.target_id]) {
      var r = runs[f.target_id];
      ctx = { temakor: tn[r.topic] || r.topic, napok: r.days, foldrajz: r.geo, fokusz: r.focus || 'nincs', uj: r.added, kiszurt: r.rejected,
              esemenyek: readTable_(ss, 'events').filter(function (x) { return x.run_id === r.run_id; }).map(function (x) { return x.title_hu; }).slice(0, 8) };
    } else if (f.target_type === 'kor' && bmap[f.target_id]) {
      var b = bmap[f.target_id];
      ctx = { napok: b.days, foldrajz: b.geo, fokusz: b.focus || 'nincs', temakorok: b.topics.map(function (t) { return tn[t] || t; }), uj_esemenyek: b.added };
    } else if (f.target_type === 'briefing' && br[f.target_id]) {
      var x = br[f.target_id], c = safeJson_(x.content_json, {}), bb = c.brief || {};
      ctx = { szerepkor: x.role, cegtipus: x.company, pontositas: x.profile_text || 'nincs', cim: bb.cim || '',
              vezetoi_osszefoglalo: bb.vezetoi_osszefoglalo || '', kiemelt_cimek: (bb.kiemelt || []).map(function (k) { return k.cim; }),
              javasolt_lepesek: bb.javasolt_lepesek || [] };
    } else if ((f.target_type === 'melyfuras' || f.target_type === 'forditas') && ev[f.target_id]) {
      var de = ev[f.target_id], dd = deepLatest_(ss, f.target_id);
      ctx = { esemeny_cim: de.title_hu, forras: de.source_name, url: de.url };
      if (f.target_type === 'melyfuras' && dd.elemzes) {
        var an = dd.elemzes.content || {};
        ctx.osszegzes = an.osszegzes || '';
        ctx.kapcsolodo_forrasok = (an.kapcsolodo_forrasok || []).map(function (k) { return k.forras_nev + ' (' + k.viszony + '): ' + k.cim_hu; });
        ctx.kutatasi_valtozok = (an.kutatasi_valtozok || []).map(function (k) { return k.valtozo; });
        ctx.kiszurt_forrasok = an._kiszurt || 0;
      } else {
        var tr = dd.teljes || dd.kivonat;
        if (tr) {
          var tc = tr.content || {};
          ctx.mod = dd.teljes ? 'teljes' : 'kivonat';
          ctx.lekeres_ok = tc.lekeres_ok;
          ctx.eredeti_nyelv = tc.eredeti_nyelv;
          ctx.minta = (tc.bekezdesek || []).slice(0, 2).map(function (b) { return String(b.szoveg || '').slice(0, 400); });
        }
      }
    }
    return { datum: String(f.ts).slice(0, 10), cel: f.target_type, promptverzio: f.prompt_ver, ertekeles: f.rating,
             cimkek: String(f.tags || ''), megjegyzes: f.comment || '', tartalom: ctx };
  });
}

/**
 * args: {key, model}. A modell a visszajelzésekből javaslatot ír a tanult irányelvekre.
 * Nem kerül élesbe: az admin a decideProposal művelettel hagyja jóvá vagy veti el.
 */
function proposeLearned_(token, a) {
  var s = requireAdmin_(token);
  var key = String(a.key || '');
  var def = PROMPTS[key];
  if (!def) throw new Error('Ismeretlen prompt.');
  var ss = db_();
  ensureSchema_(ss);
  var digest = feedbackDigest_(ss, key, 80);
  if (!digest.length) throw new Error('Ehhez a prompthoz még nincs visszajelzés.');
  var cur = getPrompt_(ss, key);
  var model = pickModel_(a.model, 'claude-sonnet-5-5', s);
  var base = assemblePrompt_(key, { parts: cur.parts, learned: '', learned_on: false }, def.sample || {});

  var system = [
    'Prompt-mérnök vagy. Egy FMCG-kereskedelmi eseményfigyelő és döntéstámogató rendszer egyik promptjához írsz "tanult irányelveket" a felhasználók visszajelzései alapján. Az irányelvek a prompt végére, a kimeneti formátum elé kerülnek. Magyarul írsz.',
    'Szabályok:',
    '1. Csak olyan irányelvet írj, amelyet több egybehangzó visszajelzés, vagy egy egyértelmű és konkrét visszajelzés alátámaszt. Egyetlen ízlésbeli eltérésből ne általánosíts.',
    '2. Minden irányelv konkrét, a modell számára végrehajtható utasítás legyen (mit tegyen, mit kerüljön, mit súlyozzon), legfeljebb két mondat. Kerüld az általános intelmeket (például "légy pontos").',
    '3. Az irányelv nem írhatja felül az alapprompt szabályait: forrásból dolgozás, kitalált tény tilalma, időablak, kimeneti JSON-szerkezet. Az ezekkel ütköző kérést hagyd ki, és indokold a kihagyott_visszajelzesek listában.',
    '4. A pozitív visszajelzések azt mutatják, mit kell megtartani: ezek ne vezessenek változtatáshoz, de erősíthetik a meglévő irányelvet.',
    '5. A meglévő tanult irányelveket tartsd meg, ha továbbra is érvényesek; pontosítsd, ha a visszajelzések ezt kívánják; töröld, ha az újabb visszajelzések ellentmondanak nekik.',
    '6. Legfeljebb ' + LEARNED_MAX + ' irányelv. Ha nincs érdemi, alátámasztott változtatás, a meglévőket add vissza változatlanul.',
    '7. Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.',
    '8. Kimenet: kizárólag egy JSON objektum, kódblokk nélkül: {"iranyelvek":[{"szoveg":string,"indoklas":string (1 mondat, mely visszajelzésekre épül),"tamogato_visszajelzesek":szám,"statusz":"uj"|"megtartott"|"modositott"}],"torolt_iranyelvek":[{"szoveg":string,"ok":string}],"kihagyott_visszajelzesek":[{"osszegzes":string,"ok":string}],"osszegzes":string (2-3 mondat a változtatásokról)}'
  ].join('\n');
  var user = JSON.stringify({
    prompt: { nev: def.name, hasznalat: def.where, alapprompt_rendszeruzenet: base.system, alapprompt_felhasznaloi_resz: base.user || 'nincs' },
    jelenlegi_tanult_iranyelvek: learnedLines_(cur.learned),
    jelenlegi_iranyelvek_bekapcsolva: cur.learned_on,
    visszajelzesek: digest
  });
  var res = callClaude_(ss, s.u, 'finomhangolas:' + key, model, system, user, 6000);
  var parsed = parseJsonLoose_(res.text);
  if (!parsed || !Array.isArray(parsed.iranyelvek)) throw new Error('A javaslat nem a várt szerkezetben érkezett. Próbáld újra, vagy válassz másik modellt.');
  var rules = parsed.iranyelvek.filter(function (r) { return r && r.szoveg; }).slice(0, LEARNED_MAX);
  parsed.iranyelvek = rules;
  var learned = rules.map(function (r) { return String(r.szoveg).replace(/\n+/g, ' ').trim(); }).join('\n');
  var id = 'P' + Date.now();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('proposals');
    var values = sh.getDataRange().getValues();
    var head = SCHEMA.proposals;
    for (var i = 1; i < values.length; i++) {
      if (values[i][head.indexOf('prompt_key')] === key && values[i][head.indexOf('status')] === 'fuggo') {
        sh.getRange(i + 1, head.indexOf('status') + 1).setValue('felulirt');
      }
    }
    appendRow_(ss, 'proposals', { proposal_id: id, created_at: nowStr_(), created_by: s.u, prompt_key: key, base_version: cur.version,
      model: model, feedback_count: digest.length, learned: learned, detail_json: JSON.stringify(parsed).slice(0, 45000),
      status: 'fuggo', decided_at: '', decided_by: '', cost_usd: res.cost });
  } finally {
    lock.releaseLock();
  }
  return { proposal_id: id, cost_usd: res.cost, ms: res.ms, info: promptsInfo_(token) };
}

/** args: {proposal_id, accept: bool, learned: (szerkesztett szöveg, nem kötelező)} */
function decideProposal_(token, a) {
  var s = requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var sh = ss.getSheetByName('proposals');
  var values = sh.getDataRange().getValues();
  var head = SCHEMA.proposals;
  var idx = -1;
  for (var i = 1; i < values.length; i++) if (String(values[i][head.indexOf('proposal_id')]) === String(a.proposal_id)) idx = i;
  if (idx < 0) throw new Error('A javaslat nem található.');
  var p = {}; head.forEach(function (h, j) { p[h] = values[idx][j]; });
  if (p.status !== 'fuggo') throw new Error('Ez a javaslat már nem függőben lévő (' + p.status + ').');
  var saved = null;
  if (a.accept) {
    var learned = checkLearned_(a.learned !== undefined && a.learned !== null ? a.learned : p.learned);
    var cur = getPrompt_(ss, p.prompt_key);
    saved = writePromptVersion_(ss, p.prompt_key, { kind: 'tanult', parts: cur.parts, learned: learned, learned_on: true,
      learned_at: nowStr_(), note: 'Finomhangolás jóváhagyva (' + p.proposal_id + ', ' + p.feedback_count + ' visszajelzés)' +
      (learned !== String(p.learned) ? ', admin által szerkesztve' : '') }, s);
  }
  sh.getRange(idx + 1, head.indexOf('status') + 1, 1, 3).setValues([[a.accept ? 'elfogadva' : 'elvetve', nowStr_(), s.u]]);
  return { saved: saved, info: promptsInfo_(token) };
}

/* =========================================================================
 * Claude API (a KÖVET Radarból átvéve)
 * ========================================================================= */

function callClaude_(ss, user, purpose, model, system, userText, maxTokens) {
  var r = callClaudeRaw_(ss, user, purpose, { model: model, max_tokens: maxTokens, system: system,
                         messages: [{ role: 'user', content: userText }] });
  return { text: r.text, ms: r.ms, cost: r.cost, stop: r.stop };
}

function callClaudeRaw_(ss, user, purpose, payload) {
  var cfg = config_(ss);
  var model = payload.model;
  // Az 5.5-ös modelleknél a gondolkodás alapból be van kapcsolva, és a tokenjei a max_tokens keretbe számítanak.
  if (!payload.thinking) {
    if (/^claude-sonnet-5/.test(model)) payload.thinking = { type: 'between_tools' };
    else if (/^claude-haiku-5/.test(model)) payload.thinking = { type: 'disabled' };
  }
  // Az Opus alapból hosszabban gondolkodik: nagyobb kimeneti keret, hogy a válasz ne szakadjon félbe.
  if (/^claude-opus-5/.test(model)) payload.max_tokens = Math.max(Number(payload.max_tokens || 0), 16000);
  // Nem admin munkamenet: a hívást a böngésző indítja a saját kulcsával. A szerverkulcs ide nem kerülhet.
  if (delegated_()) return claudeDelegated_(ss, cfg, user, purpose, payload);
  if (!REQ.sess) throw new Error('A szerveren tárolt API-kulcsot csak bejelentkezett felhasználó használhatja.');
  if (REQ.sess.r !== 'admin' && !serverKeyOn_()) throw new Error('A szerveren tárolt API-kulcsot csak admin munkamenet, vagy engedéllyel rendelkező felhasználó használhatja.');
  var cap = Number(cfg.DAILY_CAP_USD || 10);
  if (costToday_(ss) >= cap) throw new Error('Elérted a napi API-keretet (' + cap + ' USD). A config lapon emelhető.');
  if (REQ.sess.r !== 'admin') {
    var ul = serverKeyLimit_(ss, REQ.sess.u);
    if (ul.used >= ul.limit) throw new Error('Elérted a mai szerverkulcsos keretedet (' + ul.limit + ' USD). Holnap újra használhatod, vagy adj meg saját API-kulcsot a Kulcsaim oldalon.');
  }
  var key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('Nincs beállítva API-kulcs.');

  // Szándékosan nincs temperature paraméter.
  var t0 = Date.now();
  var resp, code, body, err = '';
  try {
    resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    code = resp.getResponseCode();
    body = JSON.parse(resp.getContentText());
  } catch (e) {
    err = String(e);
  }
  var ms = Date.now() - t0;
  if (err || code !== 200) {
    var msg = err || (body && body.error && body.error.message) || ('HTTP ' + code);
    logCall_(ss, user, purpose, model, 0, 0, 0, false, ms, msg, 'szerver');
    throw new Error('A Claude API hívás nem sikerült: ' + msg);
  }
  var inTok = body.usage ? body.usage.input_tokens : 0;
  var outTok = body.usage ? body.usage.output_tokens : 0;
  var searches = (body.usage && body.usage.server_tool_use && body.usage.server_tool_use.web_search_requests) || 0;
  var cost = Math.round((priceOf_(cfg, model, inTok, outTok) + searches * 0.01) * 1e5) / 1e5;
  logCall_(ss, user, purpose, model, inTok, outTok, cost, true, ms,
           (body.stop_reason && body.stop_reason !== 'end_turn' ? body.stop_reason : '') + (searches ? ' keresés:' + searches : ''), 'szerver');
  var text = (body.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
  return { text: text, ms: ms, cost: cost, stop: body.stop_reason, body: body };
}

/* =========================================================================
 * 1.5: saját kulcsos (delegált) hívások és láthatóság
 * ========================================================================= */

/** Kéréskörnyezet: a munkamenet és a böngésző által visszaküldött külső válaszok (doPost tölti fel). */
var REQ = { sess: null, resp: [], i: 0 };

/** Nem admin munkamenetben minden külső hívás a böngészőből, a felhasználó saját kulcsával megy. */
function delegated_() {
  if (!REQ.sess || REQ.sess.r === 'admin') return false;
  if (REQ.own) return true;
  return !serverKeyOn_();
}

/** Engedélyezte-e az admin, hogy a felhasználó a szerveren tárolt kulcsot használja (kérésenként egyszer olvassa a táblát). */
function serverKeyOn_() {
  if (!REQ.sess || REQ.sess.r === 'admin') return false;
  if (REQ.sk === undefined) {
    var u = findUser_(REQ.sess.u);
    REQ.sk = !!(u && (u.server_key === true || String(u.server_key).toUpperCase() === 'TRUE'));
  }
  return REQ.sk;
}

/** A felhasználó mai szerverkulcsos költsége és napi kerete (USD). Keret: a felhasználó saját értéke, különben a SERVER_KEY_DAILY_USD config. */
function serverKeyLimit_(ss, username) {
  var u = findUser_(username);
  var lim = u && u.daily_usd !== '' && u.daily_usd !== undefined && u.daily_usd !== null ? Number(u.daily_usd) : NaN;
  if (!isFinite(lim) || lim < 0) lim = Number(cfgVal_(ss, 'SERVER_KEY_DAILY_USD', 1));
  if (!isFinite(lim) || lim < 0) lim = 1;
  var today = todayStr_(), used = 0;
  readTable_(ss, 'api_calls').forEach(function (c) {
    if (String(c.ts).slice(0, 10) === today && String(c.user) === String(username) && c.key !== 'sajat') used += Number(c.cost_usd || 0);
  });
  return { limit: lim, used: Math.round(used * 1e4) / 1e4 };
}

/**
 * Delegált Claude-hívás. Ha a soron következő lépés válasza még nincs meg, a művelet egy {__need} jelzéssel áll meg:
 * a böngésző lefuttatja a kérést a saját kulcsával, és a válasszal együtt újraindítja ugyanazt a műveletet.
 * A műveletek a külső hívásaik előtt nem írnak az adatbázisba, így az újrafuttatás biztonságos.
 */
function claudeDelegated_(ss, cfg, user, purpose, payload) {
  var i = REQ.i++;
  var r = REQ.resp[i];
  if (!r) throw { __need: { kind: 'claude', i: i, purpose: purpose, payload: payload } };
  if (r.kind !== 'claude') throw new Error('A lépések sorrendje nem egyezik. Indítsd újra a műveletet.');
  var body = r.body || {}, ms = Math.max(0, Math.round(Number(r.ms) || 0));
  if (Number(r.status) !== 200 || body.type === 'error') {
    var msg = maskKeys_(String((body.error && body.error.message) || r.error || ('HTTP ' + r.status))).slice(0, 300);
    logCall_(ss, user, purpose, payload.model, 0, 0, 0, false, ms, msg, 'sajat');
    throw new Error('A Claude API hívás nem sikerült (saját kulcs): ' + msg);
  }
  var inTok = body.usage ? Number(body.usage.input_tokens) || 0 : 0;
  var outTok = body.usage ? Number(body.usage.output_tokens) || 0 : 0;
  var searches = (body.usage && body.usage.server_tool_use && Number(body.usage.server_tool_use.web_search_requests)) || 0;
  var cost = Math.round((priceOf_(cfg, payload.model, inTok, outTok) + searches * 0.01) * 1e5) / 1e5;
  logCall_(ss, user, purpose, payload.model, inTok, outTok, cost, true, ms,
           (body.stop_reason && body.stop_reason !== 'end_turn' ? body.stop_reason : '') + (searches ? ' keresés:' + searches : ''), 'sajat');
  var text = (body.content || []).filter(function (c) { return c && c.type === 'text'; }).map(function (c) { return String(c.text || ''); }).join('');
  return { text: text, ms: ms, cost: cost, stop: body.stop_reason, body: body };
}

/** OpenAlex-kulcs a szerveroldali lekérdezéshez: csak admin munkamenetben; saját kulcsos módban a böngésző teszi hozzá. */
function oaKeyFor_() {
  return delegated_() ? '' : (PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || '');
}
function oaKeyHint_() {
  return delegated_() ? 'Ellenőrizd a saját OpenAlex-kulcsodat a Kulcsaim oldalon.' :
    (oaKeyFor_() ? 'Ellenőrizd az OpenAlex API-kulcsot.' : 'Állíts be OpenAlex API-kulcsot az Admin fülön.');
}

/** OpenAlex-lekérdezések: adminnál a szerver futtatja, egyébként a böngésző (delegált lépés). */
function oaFetchAll_(reqs) {
  if (delegated_()) {
    var i = REQ.i++;
    var r = REQ.resp[i];
    if (!r) throw { __need: { kind: 'openalex', i: i, urls: reqs.map(function (q) { return q.url; }) } };
    if (r.kind !== 'openalex' || !Array.isArray(r.items) || r.items.length !== reqs.length) throw new Error('A lépések sorrendje nem egyezik. Indítsd újra a műveletet.');
    return r.items.map(function (x) {
      x = x || {};
      return { getResponseCode: function () { return Number(x.status) || 0; }, getContentText: function () { return String(x.text || ''); } };
    });
  }
  try {
    return UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + maskKeys_(String((e && e.message) || e)).slice(0, 300));
  }
}

/** Kulcsszerű részletek kitakarása hibaüzenetekből. */
function maskKeys_(t) {
  return String(t || '').replace(/sk-ant-[A-Za-z0-9_\-]+/g, 'sk-ant-***').replace(/api_key=[^&\s]+/g, 'api_key=***');
}

/** Tulajdonos-e: a tulajdonos nélküli (1.5 előtti) rekordok az admin tulajdonában vannak. */
function isOwner_(s, owner) {
  owner = String(owner || '');
  return owner ? owner === s.u : s.r === 'admin';
}

function adminNames_(ss) {
  var out = {};
  readTable_(ss, 'users').forEach(function (u) { if (u.role === 'admin') out[String(u.username)] = true; });
  return out;
}

function peopleList_(ss) {
  return readTable_(ss, 'users').filter(function (u) { return u.active === true || String(u.active).toUpperCase() === 'TRUE'; })
    .map(function (u) { return { u: String(u.username), d: u.display_name, r: u.role }; });
}

/** Aktív megosztások: elem -> címzettek. */
function shareRows_(ss) {
  return readTable_(ss, 'shares').filter(function (r) { return r.active === true || String(r.active).toUpperCase() === 'TRUE'; });
}
function shareMap_(ss) {
  var out = {};
  shareRows_(ss).forEach(function (r) { (out[r.item_type + ':' + r.item_id] = out[r.item_type + ':' + r.item_id] || []).push(String(r.to_user)); });
  return out;
}

/**
 * Láthatóság egy munkamenetre.
 *  - Hallgató: a saját tételei, plusz amit az admin megosztott vele (vagy mindenkivel).
 *  - Admin: nézet szerint: 'sajat' (alapérték, a tulajdonos nélküli régi rekordokkal), 'hallgatok', 'u:<név>', 'mind'.
 * owner: a tétel tulajdonosa (események: owner oszlop; briefing, mélyfúrás, kutatói briefing: created_by).
 */
function visibility_(ss, s, view) {
  var ownerFn, sharedTo = {}, sharedBy = {}, v = 'sajat';
  if (s.r === 'admin') {
    v = String(view || 'sajat');
    var admins = adminNames_(ss);
    if (v === 'mind') ownerFn = function () { return true; };
    else if (v === 'hallgatok') ownerFn = function (o) { return !!o && !admins[o]; };
    else if (v.indexOf('u:') === 0) { var n = v.slice(2); ownerFn = function (o) { return o === n; }; }
    else { v = 'sajat'; ownerFn = function (o) { return !o || o === s.u; }; }
  } else {
    ownerFn = function (o) { return !!o && o === s.u; };
    shareRows_(ss).forEach(function (r) {
      if (String(r.to_user) !== s.u && String(r.to_user) !== '*') return;
      var k = r.item_type + ':' + r.item_id;
      sharedTo[k] = true;
      (sharedBy[k] = sharedBy[k] || {})[String(r.by)] = true;
    });
  }
  function evOwner(e) { return String(e.owner || ''); }
  function sharedEvent(e) {
    if (s.r === 'admin') return false;
    return !!(sharedTo['esemeny:' + e.event_id] || sharedTo['kor:' + e.batch_id]) && evOwner(e) !== s.u;
  }
  return {
    view: v,
    event: function (e) { return ownerFn(evOwner(e)) || sharedEvent(e); },
    sharedEvent: sharedEvent,
    batch: function (b) { return ownerFn(String(b.user || '')) || !!sharedTo['kor:' + b.id]; },
    /** Briefing, kutatói briefing, mélyfúrás-rész: saját (vagy a nézet szerinti), illetve a megosztó által készített megosztott. */
    item: function (type, id, createdBy) {
      createdBy = String(createdBy || '');
      if (ownerFn(createdBy)) return true;
      var by = sharedBy[type + ':' + id];
      return !!(by && by[createdBy]);
    }
  };
}

/**
 * Megosztás (csak admin, csak a saját tétele). args: {item_type, item_id, to: [felhasználónév] vagy ['*']}
 * A címzettlista felülírja a korábbit; üres lista = visszavonás.
 */
var SHARE_TYPES = ['kor', 'esemeny', 'briefing', 'melyfuras', 'kutatoi'];
function share_(token, a) {
  var s = requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var type = String(a.item_type || ''), id = String(a.item_id || '').slice(0, 60);
  if (SHARE_TYPES.indexOf(type) < 0 || !id) throw new Error('Ismeretlen megosztási cél.');
  var people = {};
  peopleList_(ss).forEach(function (p) { if (p.r !== 'admin') people[p.u] = true; });
  var to = (Array.isArray(a.to) ? a.to : []).map(String).filter(function (u, i, all) { return (u === '*' || people[u]) && all.indexOf(u) === i; });
  if (to.indexOf('*') >= 0) to = ['*'];
  // A tétel létezik-e, és az adminé-e.
  var ok = false;
  if (type === 'esemeny') ok = readTable_(ss, 'events').some(function (e) { return String(e.event_id) === id && isOwner_(s, e.owner); });
  else if (type === 'kor') { var b = batchInfo_(ss).map[id]; ok = !!b && (!b.user || b.user === s.u); }
  else if (type === 'briefing') ok = readTable_(ss, 'briefs').some(function (b) { return String(b.brief_id) === id && b.created_by === s.u; });
  else if (type === 'melyfuras') ok = readTable_(ss, 'deepdives').some(function (d) { return String(d.event_id) === id && d.created_by === s.u; });
  else if (type === 'kutatoi') ok = readTable_(ss, 'rbriefs').some(function (r) { return String(r.rb_id) === id && r.created_by === s.u; });
  if (!ok) throw new Error('Csak a saját, létező tételedet oszthatod meg.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('shares');
    var values = sh.getDataRange().getValues(), head = SCHEMA.shares;
    for (var i = 1; i < values.length; i++) {
      if (values[i][head.indexOf('item_type')] === type && String(values[i][head.indexOf('item_id')]) === id &&
          (values[i][head.indexOf('active')] === true || String(values[i][head.indexOf('active')]).toUpperCase() === 'TRUE')) {
        sh.getRange(i + 1, head.indexOf('active') + 1).setValue(false);
      }
    }
    to.forEach(function (u) {
      appendRow_(ss, 'shares', { share_id: 'S' + Date.now() + Math.floor(Math.random() * 1000), ts: nowStr_(), by: s.u,
        item_type: type, item_id: id, to_user: u, active: true });
    });
  } finally {
    lock.releaseLock();
  }
  return { item: type + ':' + id, to: to, shares: shareMap_(ss) };
}


function priceOf_(cfg, model, inTok, outTok) {
  var prices = safeJson_(cfg.PRICES_JSON, {});
  var p = prices[model] || { in: 2, out: 10 };
  return Math.round(((inTok * p.in + outTok * p.out) / 1e6) * 1e5) / 1e5;
}

function logCall_(ss, user, purpose, model, inTok, outTok, cost, ok, ms, error, keyOwner) {
  appendRow_(ss, 'api_calls', { ts: nowStr_(), user: user, purpose: purpose, model: model,
    input_tokens: inTok, output_tokens: outTok, cost_usd: cost, ok: ok, ms: ms, error: error || '', key: keyOwner || 'szerver' });
}

/** A napi keret csak a szerverkulcs (admin) költségét számolja; a saját kulcsos hívások a felhasználót terhelik. */
function costToday_(ss) {
  var today = todayStr_();
  return Math.round(readTable_(ss, 'api_calls').reduce(function (sum, c) {
    return String(c.ts).slice(0, 10) === today && c.key !== 'sajat' ? sum + Number(c.cost_usd || 0) : sum;
  }, 0) * 1e4) / 1e4;
}

/* =========================================================================
 * Felhasználók, jelszavak
 * ========================================================================= */

function hashPassword_(password, salt) {
  var h = salt + '|' + password;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8);
    h = bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  }
  return h;
}

function createUser_(ss, username, display, role, password) {
  var salt = Utilities.getUuid();
  appendRow_(ss, 'users', { username: String(username).toLowerCase(), display_name: display, role: role,
    salt: salt, pw_hash: hashPassword_(password, salt), active: true, created_at: nowStr_() });
}

function findUser_(username) {
  var name = String(username || '').toLowerCase().trim();
  var rows = readTable_(db_(), 'users');
  for (var i = 0; i < rows.length; i++) if (String(rows[i].username).toLowerCase() === name) return rows[i];
  return null;
}

function validateUsername_(u) {
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(String(u || ''))) {
    throw new Error('A felhasználónév 3 és 30 karakter közötti legyen (betű, szám, pont, kötőjel, aláhúzás).');
  }
}

function validatePassword_(p) {
  if (String(p || '').length < 10) throw new Error('A jelszó legalább 10 karakter legyen.');
}

/* =========================================================================
 * Adatbázis segédfüggvények
 * ========================================================================= */

function db_() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) throw new Error('Az adatbázis még nincs beállítva.');
  return SpreadsheetApp.openById(id);
}

function readTable_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return [];
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0];
  return values.slice(1).filter(function (r) { return r.join('') !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) {
      var v = r[i];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Europe/Budapest', h === 'published' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss');
      o[h] = v;
    });
    return o;
  });
}

function appendRow_(ss, name, obj) {
  appendRows_(ss, name, [obj]);
}

function appendRows_(ss, name, objs) {
  if (!objs.length) return;
  var sh = ss.getSheetByName(name);
  var head = SCHEMA[name];
  // A dátumszerű szövegeket a Sheets ne alakítsa át: a published oszlop szövegként kerül be.
  var rows = objs.map(function (o) {
    return head.map(function (h) {
      var v = o[h] === undefined ? '' : o[h];
      return (h === 'published' && v) ? "'" + v : v;
    });
  });
  // Egy sornál appendRow: a Sheets atomikusan fűzi hozzá, így a párhuzamos hívások (például a mélyfúrás egyszerre futó
  // lépései) naplósorai nem írják felül egymást.
  if (rows.length === 1) { sh.appendRow(rows[0]); return; }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
}

function config_(ss) {
  var out = {};
  readTable_(ss, 'config').forEach(function (r) { out[r.key] = r.value; });
  return out;
}

/** Egy config-érték beírása vagy felvétele. */
function setCfg_(ss, key, value, note) {
  var sh = ss.getSheetByName('config');
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  appendRow_(ss, 'config', { key: key, value: value, note: note || '' });
}

function safeJson_(s, dflt) {
  try { return s ? JSON.parse(s) : dflt; } catch (e) { return dflt; }
}

function parseJsonLoose_(text) {
  if (!text) return null;
  var t = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch (e) {}
  var a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) {} }
  return null;
}

function normUrl_(u) {
  return String(u || '').trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
}

function nowStr_() { return Utilities.formatDate(new Date(), 'Europe/Budapest', 'yyyy-MM-dd HH:mm:ss'); }
function todayStr_() { return Utilities.formatDate(new Date(), 'Europe/Budapest', 'yyyy-MM-dd'); }
function shiftDate_(ymd, deltaDays) {
  var d = new Date(String(ymd).slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
}