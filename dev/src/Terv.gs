/**
 * Eseményradar 2.0: Kutatási terv (külön fájl: Terv.gs, az Elemzes.gs UTÁN)
 *
 * Bemenet: egy kész elemzés (vagy közvetlenül a gyűjtött és értékelt anyag) és szabad szöveges megszorítások (idő, adat, szerep).
 * Folyamat (a felület vezérli, lépésenként külön hívás, így egyik sem éri el a 6 perces korlátot; mint a Jovokep.gs forgatókönyveinél):
 *   1. plBase    : bevezetés, forrásösszefoglaló, kutatási rés, az A, B, C opció váza (három eltérő irány és módszertan)
 *   2. plOption  : opciónként (párhuzamosan) cél, kérdések, hipotézisek, módszertan, induló források, várható kontribúció, kockázatok
 *   3. plCompare : összehasonlító táblázat (a háttér számolja az összpontszámot) és ajánlás
 *
 * Alapelvek:
 *  - Az induló források csak a gyűjtött forráslistából jöhetnek (sorszámmal, linkkel). Minden más csak keresési irány és kulcskifejezés,
 *    kitalált hivatkozás nincs.
 *  - Az elemzés forráslistájának számozása változatlanul átkerül a tervbe, így a két fül hivatkozásai egyeznek.
 *  - Nincs külön ütemezés szakasz (Arnold döntése, 2026-12-10).
 */

if (typeof PROMPTS.an_report === 'undefined') throw new Error('A Terv fájlnak az Elemzes fájl után kell következnie (a szerkesztőben húzd lejjebb).');

APP_VERSION = '2.0-dev-11';

SCHEMA.plans = ['pl_id', 'tpl_id', 'owner', 'created_at', 'an_id', 'constraints', 'params_json', 'item_count', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
  'content_json', 'content_json2', 'content_json3'];
SCHEMA.plan_parts = ['pp_id', 'pl_id', 'part', 'owner', 'created_at', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms', 'content_json', 'content_json2', 'content_json3'];

CONFIG_V13.push(
  { key: 'MODEL_PLAN', value: 'claude-sonnet-5-5', note: 'Kutatási terv: az alapértelmezett modell' }
);

var PL_CODES = ['A', 'B', 'C'];
var PL_CRIT = [
  { id: 'ujdonsag', label: 'Elméleti újdonság' },
  { id: 'modszer', label: 'Módszertani szigor' },
  { id: 'adat', label: 'Adat-hozzáférhetőség' },
  { id: 'ido', label: 'Időigény (5 = rövid)' },
  { id: 'kockazat', label: 'Kockázat (5 = alacsony)' },
  { id: 'illeszkedes', label: 'Illeszkedés a megszorításokhoz' }
];
var PL_FEAS = ['jo', 'kozepes', 'nehez'];
var PL_NODASH = 'Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.';
var PL_SZEREP = 'Doktori témavezetői tapasztalattal rendelkező kutatásmódszertani tanácsadó vagy. Egy gyakorló vezető (üzleti doktori hallgató) kutatási tervét segíted kidolgozni a begyűjtött és értékelt források alapján. Magyarul írsz, konkrétan és megvalósíthatóan, az elméleti és a gyakorlati hozzájárulást egyaránt szem előtt tartva. Kizárólag a megadott forráslistára hivatkozol, saját tudásból nem adsz hozzá forrást, tényt, dátumot vagy számot; általános módszertani ismereteket használhatsz.';

var PL_VARS = {
  megszoritasok: 'a hallgató megszorításai (idő, adat, szerep), szabad szöveg',
  elemzes: 'a kész elemzés tömör szövege (vagy: nincs, ha a terv közvetlenül a gyűjtésből készül)',
  osszetetel: 'a forráslista összetétele',
  darab: 'a források száma',
  forrasok: 'a számozott forráslista (típus, témakör, cím, kiadó, kivonat, AI-indok)'
};
var PL_OPT_VARS = {
  vaz: 'a terv közös része: bevezetés, forrásösszefoglaló, kutatási rés',
  opcio_kod: 'a kidolgozandó opció betűjele (A, B vagy C)',
  opcio_nev: 'az opció neve',
  opcio_irany: 'az opció iránya: mit vizsgál',
  opcio_modszer: 'az opció módszertani megközelítése',
  opcio_egy_mondatban: 'az opció összefoglalója egy mondatban',
  tobbi_opcio: 'a másik két opció (betűjel, név, módszertani megközelítés)'
};

/* =========================================================================
 * Promptok
 * ========================================================================= */

function plSample_(extra) {
  var base = {
    megszoritasok: 'Három év áll rendelkezésre, munka mellett. Saját vállalati adathoz korlátozottan férek hozzá, nyilvános statisztikák és interjúk lehetségesek.',
    elemzes: 'Helyzetkép: a keresletelőrejelzésben egyre több a gépi tanulásos megoldás [1, 2].\nSzakirodalmi kép: a modellek pontossága promóciós adattal javul [2]; kutatási rés: kevés a magyar adatokon végzett vizsgálat.',
    osszetetel: '1 hír a napi hírfolyamból, 1 tudományos cikk', darab: '2',
    forrasok: '[1] Típus: hír (napi hírfolyam) | Témakör: Keresletelőrejelzés | AI-relevancia: 4/5\nCím: Az UNFI kiterjeszti az AI-alapú előrejelzést a beszállítókra\nKiadó: Distribution Strategy | Megjelenés: 2026-12-08\nAlap: a cikk szövege alapján\nKivonat: A nagykereskedő a beszállítói hálózatra is kiterjeszti az AI-modellt.\n\n' +
      '[2] Típus: tudományos cikk | Témakör: Keresletelőrejelzés | AI-relevancia: 5/5\nCím: Machine learning for grocery demand forecasting\nSzerzők, folyóirat: Kovács A.; Smith J., Int. J. of Forecasting | Megjelenés: 2024\nAlap: az absztrakt alapján\nKivonat: Gradiens boosting és LSTM összehasonlítása 1200 termék heti eladásain.'
  };
  Object.keys(extra || {}).forEach(function (k) { base[k] = extra[k]; });
  return tplSample_(base);
}

var PL_CONTEXT_PART = { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user', req: ['terulet', 'tema', 'kulcsfogalmak'],
  help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.', text: TPL_CONTEXT_TEXT };
var PL_EXCL_PART = { id: 'kizarasok', label: '6. Kizárások', role: 'system',
  text: 'Amit a hallgató nem érdekel: {{nem_erdekli}}. Ilyen irányú kutatási opciót ne javasolj, és ilyen témájú forrásra ne építs.' };

PROMPTS.pl_base = {
  name: 'Kutatási terv: közös rész és a három opció váza',
  where: 'Kutatási terv fül, első lépés: a kész elemzésből (vagy a gyűjtött anyagból) és a megszorításokból bevezetés, forrásösszefoglaló, kutatási rés és az A, B, C opció váza (három eltérő irány és módszertan). A második lépés opciónként dolgozza ki.',
  vars: tplVars_(PL_VARS),
  sample: plSample_(),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system', text: PL_SZEREP },
    PL_CONTEXT_PART,
    { id: 'feladat', label: '3. Feladat, megszorítások és források', role: 'user', req: ['forrasok'],
      help: 'A hallgató megszorításai, a kész elemzés tömör szövege (ha van) és a számozott forráslista kerül ide.',
      text: [
        'Feladat: készíts kutatási tervet a doktori téma köré a begyűjtött források alapján. Ebben a lépésben a terv közös részét és három, egymástól jól elkülönülő kutatási opció vázát add meg (a kidolgozás egy következő lépés).',
        '',
        'A hallgató megszorításai (idő, adat, szerep): {{megszoritasok}}',
        '',
        'A kész elemzés (ha van):',
        '{{elemzes}}',
        '',
        'Forráslista ({{darab}} tétel; összetétel: {{osszetetel}}):',
        '{{forrasok}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. A bevezetés (3-5 mondat) a téma tágabb jelentőségét és a mostani fejleményeket köti össze. A forrásösszefoglaló (4-6 mondat) a források fő üzenetét adja, a sorszámokkal. A kutatási rés (2-4 tétel) olyan kérdés, módszer, adat vagy kontextus, amelyet a források alapján még nem vizsgáltak vagy amelyről ellentmondó eredmények vannak; az, hogy valami nem szerepel a listán, önmagában nem rés.',
        '2. Minden állításhoz, amely a forrásokra épül, add meg a forráslista sorszámait a "forrasok" mezőkben. Forráson kívüli tényt, dátumot, számot ne írj.',
        '3. A hallgató megszorításait vedd komolyan: az opciók legyenek megvalósíthatók a megadott idő, adat és szerep mellett. Ha a megszorítás nincs megadva, számolj 2-3 év kutatási idővel és nyilvános, valamint interjúval elérhető adatokkal.',
        '4. ' + PL_NODASH
      ].join('\n') },
    { id: 'opciok', label: '5. Az A, B, C opciók szabályai', role: 'system',
      text: [
        'Az A, B, C opció három eltérő kutatási irány ÉS eltérő módszertani megközelítés, nem ugyanannak a tervnek három változata. Eltérő módszertani családokból válassz, például: kvantitatív ökonometria vagy előrejelző modell; kvalitatív esettanulmány, interjú, Delphi vagy Q-módszer; modellezés és szimuláció (ágensalapú, rendszerdinamikai, Monte Carlo); kísérlet vagy conjoint-elemzés; vegyes módszertan.',
        'Mindegyik opció épüljön a kutatási résre vagy a forrásokból kirajzolódó, időszerű kérdésre, és igazodjon a hallgató doktori témájához. Az "irany" 1-2 mondat arról, mit vizsgál, a "modszertani_megkozelites" a módszer megnevezése röviden (például "panel-ökonometria", "többszörös esettanulmány", "ágensalapú szimuláció"), az "egy_mondatban" a lényeg egy mondatban.',
        'Az opciók betűjele A, B, C legyen, mindegyik pontosan egyszer.'
      ].join('\n') },
    PL_EXCL_PART,
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben (a forrasok mezők a forráslista sorszámait tartalmazó számtömbök):',
        '{"cim":string,"bevezetes":string,"forrasosszefoglalo":string,"forrasosszefoglalo_forrasok":[szám],' +
        '"kutatasi_res":[{"res":string,"indoklas":string,"forrasok":[szám]}],' +
        '"opciok":[{"kod":"A"|"B"|"C","nev":string,"irany":string,"modszertani_megkozelites":string,"egy_mondatban":string,"forrasok":[szám]}] (pontosan 3),' +
        '"korlatok":string (1-3 mondat: mire alapoz a terv, mi hiányzik a forrásbázisból)}'
      ].join('\n') }
  ]
};

PROMPTS.pl_option = {
  name: 'Kutatási terv: egy opció kidolgozása',
  where: 'Kutatási terv fül, második lépés: opciónként külön hívás (párhuzamosan). Az A, B vagy C opciót doktori kutatási tervvázlat szintjén dolgozza ki: cél, kérdések, hipotézisek, módszertan, induló források, várható hozzájárulás, kockázatok.',
  vars: tplVars_(Object.assign({}, PL_VARS, PL_OPT_VARS)),
  sample: plSample_({
    vaz: 'Bevezetés: a keresletelőrejelzés a kereskedelem egyik kulcsterülete. Kutatási rés: kevés a magyar adatokon végzett, promóciós hatást is mérő vizsgálat.',
    opcio_kod: 'A', opcio_nev: 'Promóciós hatás az előrejelzés pontosságában', opcio_irany: 'Azt vizsgálja, mennyit javít az előrejelzésen a promóciós adat.',
    opcio_modszer: 'panel-ökonometria és előrejelző modellek összevetése', opcio_egy_mondatban: 'Termék-hét panel, promóciós változókkal bővített modellek.',
    tobbi_opcio: 'B | Beszerzési döntések a vezetők szemszögéből | többszörös esettanulmány; C | Készletezési politika szimulációja | ágensalapú szimuláció'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system', text: PL_SZEREP },
    PL_CONTEXT_PART,
    { id: 'feladat', label: '3. Feladat, a terv közös része és a források', role: 'user', req: ['opcio_kod', 'opcio_nev', 'forrasok'],
      help: 'A kidolgozandó opció, a terv közös része (bevezetés, forrásösszefoglaló, kutatási rés), a másik két opció, a megszorítások és a forráslista kerül ide.',
      text: [
        'Feladat: dolgozd ki a(z) {{opcio_kod}} opciót doktori kutatási tervvázlat szintjén.',
        'Az opció neve: {{opcio_nev}}',
        'Iránya: {{opcio_irany}}',
        'Módszertani megközelítése: {{opcio_modszer}}',
        'Egy mondatban: {{opcio_egy_mondatban}}',
        '',
        'A terv közös része:',
        '{{vaz}}',
        '',
        'A másik két opció (ezektől lényegesen különbözzön, ne ismételd őket): {{tobbi_opcio}}',
        '',
        'A hallgató megszorításai (idő, adat, szerep): {{megszoritasok}}',
        '',
        'Forráslista ({{darab}} tétel; összetétel: {{osszetetel}}):',
        '{{forrasok}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Kutatási kérdés 2-4 db, konkrét, empirikusan megválaszolható, egymásra épülő. Hipotézist csak akkor adj, ha a módszertan ezt természetesen megengedi (például kvantitatív vagy kísérleti terv); kvalitatív vagy feltáró tervnél a hipotézisek listája legyen üres, és a "hipotezis_megjegyzes" mezőben indokold, miért.',
        '2. A módszertan ötrészes: terv (a kutatási design megnevezése és logikája), minta (ki vagy mi, mekkora, hogyan választják ki), adat (milyen adat, honnan, milyen változókkal), elemzés (milyen eljárások, modellek), érvényesség (belső és külső érvényesség, megbízhatóság, a fő torzítások kezelése).',
        '3. Induló forrásként KIZÁRÓLAG a forráslista tételeit nevezheted meg, a sorszámukkal és azzal, hogy mire jók ennél az opciónál (például keretelmélet, módszertani minta, adatforrás, megerősítő vagy ellentmondó eredmény). Ami nem szerepel a listán, azt ne nevezd forrásnak: azt keresési irányként add meg (3-6 db: kulcskifejezés, hol érdemes keresni, miért).',
        '4. A várható kontribúció három külön szempont: elméleti, módszertani, gyakorlati. Legyen reális, ne túlzó.',
        '5. A kockázatoknál (2-4) minden kockázathoz adj enyhítést. A megvalósíthatóságot ("jo", "kozepes", "nehez") a hallgató megszorításaihoz mérd, és indokold egy-két mondatban.',
        '6. ' + PL_NODASH
      ].join('\n') },
    { id: 'mezok', label: '5. A mezők jelentése', role: 'system',
      text: [
        'cel: az opció kutatási célja 1-2 mondatban.',
        'kutatasi_kerdesek: 2-4 kérdés. hipotezisek: [{"hipotezis":..., "kerdes": a kapcsolódó kérdés sorszáma (1-től)}], vagy üres lista.',
        'modszertan: terv, minta, adat, elemzes, ervenyesseg (mindegyik 2-4 mondat).',
        'indulo_forrasok: [{"forras": sorszám, "mire_jo": 1 mondat}] (legfeljebb 6, csak a listáról). keresesi_iranyok: [{"kifejezes":..., "hol":..., "miert":...}].',
        'varhato_kontribucio: {"elmeleti":..., "modszertani":..., "gyakorlati":...}. kockazatok: [{"kockazat":..., "enyhites":...}].',
        'megvalosithatosag: "jo" | "kozepes" | "nehez", megvalosithatosag_indoklas: 1-2 mondat.'
      ].join('\n') },
    PL_EXCL_PART,
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"cel":string,"kutatasi_kerdesek":[string],"hipotezisek":[{"hipotezis":string,"kerdes":szám}],"hipotezis_megjegyzes":string,' +
        '"modszertan":{"terv":string,"minta":string,"adat":string,"elemzes":string,"ervenyesseg":string},' +
        '"indulo_forrasok":[{"forras":szám,"mire_jo":string}],"keresesi_iranyok":[{"kifejezes":string,"hol":string,"miert":string}],' +
        '"varhato_kontribucio":{"elmeleti":string,"modszertani":string,"gyakorlati":string},' +
        '"kockazatok":[{"kockazat":string,"enyhites":string}],"megvalosithatosag":"jo"|"kozepes"|"nehez","megvalosithatosag_indoklas":string}'
      ].join('\n') }
  ]
};

PROMPTS.pl_compare = {
  name: 'Kutatási terv: összehasonlítás és ajánlás',
  where: 'Kutatási terv fül, harmadik lépés: a három kidolgozott opciót hat szempont szerint pontozza, erősségeket és gyengeségeket ad, és ajánlást fogalmaz meg. Az összpontszámot a háttér számolja a pontokból.',
  vars: tplVars_({ megszoritasok: PL_VARS.megszoritasok, opciok: 'a három kidolgozott opció tömör leírása', szempontok: 'az értékelési szempontok listája' }),
  sample: plSample_({ opciok: 'A | Promóciós hatás az előrejelzés pontosságában\n  Cél: ...\n  Módszertan: ...\nB | ...\nC | ...',
    szempontok: 'ujdonsag: Elméleti újdonság; modszer: Módszertani szigor; adat: Adat-hozzáférhetőség; ido: Időigény (5 = rövid); kockazat: Kockázat (5 = alacsony); illeszkedes: Illeszkedés a megszorításokhoz' }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system', text: PL_SZEREP },
    PL_CONTEXT_PART,
    { id: 'feladat', label: '3. Feladat és az opciók', role: 'user', req: ['opciok'],
      help: 'A három kidolgozott opció tömör leírása és a megszorítások kerül ide.',
      text: [
        'Feladat: hasonlítsd össze a három kutatási opciót, és ajánlj egyet a hallgatónak.',
        'A hallgató megszorításai (idő, adat, szerep): {{megszoritasok}}',
        '',
        'Az opciók:',
        '{{opciok}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Minden opciót minden szempont szerint pontozz 1-5 között, és adj rövid (1 mondat) indoklást. A skálát használd ki, ne adj mindenre 3-4 pontot, és ne pontozz egyformán, ha az opciók különböznek.',
        '2. A pontszám iránya minden szempontnál azonos: magasabb = kedvezőbb. Az időigénynél az 5 a rövid, a kockázatnál az 5 az alacsony kockázat.',
        '3. Az erősségek és gyengeségek (opciónként 2-3 rövid tétel) a kidolgozott tartalomból következzenek, ne általánosságok legyenek.',
        '4. Az ajánlás egy opció betűjele és indoklása (3-5 mondat) a hallgató megszorításaihoz mérve. Add meg azt is, mikor lenne jobb a másik két opció valamelyike ("mikor_mas"), és ha van értelme, hogyan kapcsolható össze két opció ("kombinacio", különben üres).',
        '5. ' + PL_NODASH
      ].join('\n') },
    { id: 'szempontok', label: '5. Az értékelési szempontok', role: 'system',
      text: 'A szempontok (azonosító: név): {{szempontok}}. Az "ertekelesek" minden opciónál mind a hat szempontot tartalmazza, az azonosítók változtatás nélkül.' },
    PL_EXCL_PART,
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben:',
        '{"ertekelesek":[{"kod":"A"|"B"|"C","pontok":[{"szempont":"ujdonsag"|"modszer"|"adat"|"ido"|"kockazat"|"illeszkedes","pont":1|2|3|4|5,"megjegyzes":string}],"erossegek":[string],"gyengesegek":[string]}],' +
        '"ajanlas":{"valasztott_kod":"A"|"B"|"C","indoklas":string,"mikor_mas":string,"kombinacio":string}}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('pl_base', 'pl_option', 'pl_compare');

/* =========================================================================
 * Műveletek
 * ========================================================================= */

ACTIONS.plPreview = function (t, a) { return plPreview_(t, a); };
ACTIONS.plBase = function (t, a) { return plBase_(t, a); };
ACTIONS.plOption = function (t, a) { return plOption_(t, a); };
ACTIONS.plCompare = function (t, a) { return plCompare_(t, a); };
ACTIONS.plGet = function (t, a) { return plGet_(t, a); };
ACTIONS.plList = function (t, a) { return plList_(t, a); };

/* =========================================================================
 * Közös részek
 * ========================================================================= */

/** Az elemzés tömör szövege a tervezési promptokhoz (a forráslista sorszámaival). */
function plReportText_(rep) {
  if (!rep) return 'nincs (a tervet közvetlenül a gyűjtött forrásokból készíted)';
  var refs = function (a) { return a && a.length ? ' [' + a.join(', ') + ']' : ''; };
  var out = ['Helyzetkép: ' + rep.helyzetkep];
  (rep.temakorok || []).forEach(function (t) {
    out.push('Témakör: ' + t.temakor);
    (t.megallapitasok || []).forEach(function (m) { out.push('- ' + m.megallapitas + refs(m.forrasok)); });
    if (t.trend) out.push('  Trend: ' + t.trend + refs(t.trend_forrasok));
  });
  var sk = rep.szakirodalmi_kep || {};
  if ((sk.konszenzus || []).length) out.push('Szakirodalmi konszenzus: ' + sk.konszenzus.map(function (x) { return x.allitas + refs(x.forrasok); }).join(' | '));
  if ((sk.vitak || []).length) out.push('Viták a szakirodalomban: ' + sk.vitak.map(function (x) { return x.vita + refs(x.forrasok); }).join(' | '));
  if ((sk.kutatasi_res || []).length) out.push('Kutatási rés az elemzés szerint: ' + sk.kutatasi_res.map(function (x) { return x.res + ' (' + x.indoklas + ')' + refs(x.forrasok); }).join(' | '));
  if ((rep.doktori_temanak || []).length) out.push('A doktori témának: ' + rep.doktori_temanak.map(function (x) { return x.szempont + ': ' + x.jelentes + refs((x.hir_forrasok || []).concat(x.tud_forrasok || [])); }).join(' | '));
  (rep.melyfuras || []).forEach(function (d, i) {
    out.push('Mélyfúrás M' + (i + 1) + ': ' + d.cim + '. ' + d.osszegzes);
    if ((d.valtozok || []).length) out.push('  Kutatási változók: ' + d.valtozok.map(function (v) { return v.valtozo + ' (' + v.szerep + ', mérés: ' + v.meres + ')'; }).join('; '));
    if ((d.nyitott_kerdesek || []).length) out.push('  Nyitott kérdések: ' + d.nyitott_kerdesek.join(' | '));
  });
  if (rep.korlatok) out.push('Az elemzés korlátai: ' + rep.korlatok);
  return out.join('\n');
}

function plBaseVars_(ctx, sources, report, constraints, topics, o) {
  var vars = tplPromptVars_(ctx.f);
  vars.megszoritasok = constraints || 'nincs megadva';
  vars.elemzes = plReportText_(report);
  vars.osszetetel = anCompositionText_(sources);
  vars.darab = String(sources.length);
  vars.forrasok = sources.length ? anSourcesText_(sources) : '(nincs forrás)';
  return vars;
}

function plCons_(v) { return anText_(v, 1500); }

/** Az elemzés (ha van) és a forráslista: a tervhez használt alap. Az elemzés a saját sablonhoz tartozó, saját elemzés lehet. */
function plInput_(ss, s, ctx, a) {
  var constraints = plCons_(a.constraints);
  if (a.an_id) {
    var row = anRead_(ss, s, a.an_id);
    if (String(row.owner) !== s.u || String(row.tpl_id) !== ctx.tpl_id) throw new Error('Az elemzés nem a most használt sablonhoz tartozik.');
    var c = anJoin_(row);
    if (!c.report || !(c.sources || []).length) throw new Error('Az elemzés tartalma nem olvasható.');
    var params = safeJson_(row.params_json, {});
    var ids = (params.topic_ids || []).map(String);
    var topics = ctx.plan.temakorok.filter(function (t) { return ids.indexOf(t.id) >= 0; });
    return { an_id: String(row.an_id), sources: c.sources, report: c.report, constraints: constraints, topics: topics, params: params };
  }
  var o = anOpts_(ss, a);
  var col = anCollect_(ss, s.u, ctx, anTopicIds_(ctx, a.topic_ids), o);
  if (col.sources.length < AN_MIN_SOURCES) {
    throw new Error('A terv alapjául legalább ' + AN_MIN_SOURCES + ' AI-val értékelt forrás kell, a beállításokkal ' + col.sources.length + ' van. Válassz egy kész elemzést, vagy módosítsd a szűrőket.');
  }
  return { an_id: '', sources: col.sources, report: null, constraints: constraints, topics: col.topics,
    params: { topic_ids: col.topics.map(function (t) { return t.id; }), min_rel: o.minRel, days: o.days, use_feed: o.feed, use_sci: o.sci, use_deep: o.deep, only_read: o.onlyRead, max_items: o.max } };
}

function plRead_(ss, s, id) {
  var row = readTable_(ss, 'plans').filter(function (r) { return String(r.pl_id) === String(id); })[0];
  if (!row || (String(row.owner) !== s.u && s.r !== 'admin')) throw new Error('A kutatási terv nem található.');
  return row;
}

function plCheckOwner_(s, row) {
  if (s.r !== 'admin' && String(row.owner) !== s.u) throw new Error('Ezt a lépést csak a terv készítője vagy admin indíthatja.');
}

function plParts_(ss, id) {
  var out = {};
  readTable_(ss, 'plan_parts').forEach(function (r) {
    if (String(r.pl_id) !== String(id)) return;
    out[r.part] = { content: anJoin_(r), model: String(r.model || ''), prompt_ver: r.prompt_ver, created_at: String(r.created_at), cost_usd: Number(r.cost_usd) || 0, ms: Number(r.ms) || 0, cached: true };
  });
  return out;
}

function plStorePart_(ss, id, part, s, meta, content) {
  var cells = anCells_(content);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // Újragenerálásnál az előző változat sora törlődik, hogy a részenként egy érvényes tartalom maradjon.
    var sh = ss.getSheetByName('plan_parts'), values = sh.getDataRange().getValues(), head = SCHEMA.plan_parts;
    var ci = head.indexOf('pl_id'), cp = head.indexOf('part');
    for (var i = values.length - 1; i >= 1; i--) {
      if (String(values[i][ci]) === String(id) && String(values[i][cp]) === String(part)) sh.deleteRow(i + 1);
    }
    appendRow_(ss, 'plan_parts', Object.assign({ pp_id: 'PP' + Date.now() + Math.floor(Math.random() * 1000), pl_id: id, part: part, owner: s.u, created_at: nowStr_(), model: meta.model,
      prompt_ver: meta.prompt_ver, ok: true, cost_usd: meta.cost, ms: meta.ms }, cells));
  } finally { lock.releaseLock(); }
  return { content: content, model: meta.model, prompt_ver: meta.prompt_ver, created_at: nowStr_(), cost_usd: meta.cost, ms: meta.ms, cached: false };
}

function plSummary_(r) {
  return { pl_id: String(r.pl_id), tpl_id: String(r.tpl_id), owner: String(r.owner), created_at: String(r.created_at), an_id: String(r.an_id || ''), constraints: String(r.constraints || ''),
    params: safeJson_(r.params_json, {}), item_count: Number(r.item_count) || 0, model: String(r.model || ''), prompt_ver: r.prompt_ver, cost_usd: Number(r.cost_usd) || 0, ms: Number(r.ms) || 0 };
}

/** A terv alapja a tárolt sorból (a további lépésekhez). */
function plBaseOf_(ss, s, id) {
  var row = plRead_(ss, s, id), c = anJoin_(row);
  if (!c.base || !(c.base.opciok || []).length) throw new Error('A terv váza nem olvasható.');
  var an = null;
  if (row.an_id) {
    var ar = readTable_(ss, 'analyses').filter(function (r) { return String(r.an_id) === String(row.an_id); })[0];
    if (ar) an = anJoin_(ar).report || null;
  }
  return { row: row, base: c.base, sources: c.sources || [], report: an };
}

function plVazText_(b) {
  var refs = function (a) { return a && a.length ? ' [' + a.join(', ') + ']' : ''; };
  return ['Bevezetés: ' + b.bevezetes, 'Forrásösszefoglaló: ' + b.forrasosszefoglalo + refs(b.forrasosszefoglalo_forrasok),
    'Kutatási rés: ' + (b.kutatasi_res || []).map(function (x) { return x.res + ' (' + x.indoklas + ')' + refs(x.forrasok); }).join(' | ')].join('\n');
}

function plOptVars_(ctx, pb, idx) {
  var o = pb.base.opciok[idx];
  var vars = plBaseVars_(ctx, pb.sources, pb.report, pb.row.constraints, null);
  vars.vaz = plVazText_(pb.base);
  vars.opcio_kod = o.kod; vars.opcio_nev = o.nev; vars.opcio_irany = o.irany; vars.opcio_modszer = o.modszertani_megkozelites; vars.opcio_egy_mondatban = o.egy_mondatban;
  vars.tobbi_opcio = pb.base.opciok.filter(function (x, i) { return i !== idx; }).map(function (x) { return x.kod + ' | ' + x.nev + ' | ' + x.modszertani_megkozelites; }).join('; ');
  return vars;
}

function plOptDigest_(o, d) {
  var m = d.modszertan || {};
  return o.kod + ' | ' + o.nev + ' (' + o.modszertani_megkozelites + ')\n  Cél: ' + d.cel + '\n  Kutatási kérdések: ' + (d.kutatasi_kerdesek || []).join(' / ') +
    '\n  Hipotézisek: ' + ((d.hipotezisek || []).map(function (h) { return h.hipotezis; }).join(' / ') || 'nincs') +
    '\n  Terv: ' + m.terv + '\n  Minta: ' + m.minta + '\n  Adat: ' + m.adat + '\n  Elemzés: ' + m.elemzes +
    '\n  Várható kontribúció: elméleti: ' + (d.varhato_kontribucio || {}).elmeleti + '; módszertani: ' + (d.varhato_kontribucio || {}).modszertani + '; gyakorlati: ' + (d.varhato_kontribucio || {}).gyakorlati +
    '\n  Kockázatok: ' + (d.kockazatok || []).map(function (k) { return k.kockazat; }).join(' / ') +
    '\n  Megvalósíthatóság a kidolgozó szerint: ' + d.megvalosithatosag + ' (' + d.megvalosithatosag_indoklas + ')';
}

/* =========================================================================
 * Előnézet
 * ========================================================================= */

/**
 * Kitöltött előnézet: pontosan ez menne a modellnek. Nem hív modellt.
 * args: {key: 'pl_base'|'pl_option'|'pl_compare', tpl_id, an_id, constraints, (szűrők, ha nincs an_id), pl_id, idx}
 */
function plPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a);
  var key = ['pl_base', 'pl_option', 'pl_compare'].indexOf(a.key) >= 0 ? a.key : 'pl_base';
  var vars, note = '';
  if (key === 'pl_base') {
    var inp = plInput_(ss, s, ctx, a);
    vars = plBaseVars_(ctx, inp.sources, inp.report, inp.constraints);
  } else {
    var pb = plBaseOf_(ss, s, a.pl_id);
    if (key === 'pl_option') {
      var idx = anInt_(a.idx, 0, 2, 0);
      vars = plOptVars_(ctx, pb, idx);
    } else {
      var parts = plParts_(ss, pb.row.pl_id), done = true, ops = [];
      pb.base.opciok.forEach(function (o, i) { var p = parts['opcio' + PL_CODES[i]]; if (!p) done = false; else ops.push(plOptDigest_(o, p.content)); });
      vars = plBaseVars_(ctx, pb.sources, pb.report, pb.row.constraints);
      vars.opciok = ops.join('\n') || '(az opciók még nincsenek kidolgozva)';
      vars.szempontok = PL_CRIT.map(function (c) { return c.id + ': ' + c.label; }).join('; ');
      if (!done) note = 'A három opció kidolgozása még nem készült el, ezért az előnézet hiányos.';
    }
  }
  var pr = renderPrompt_(ss, key, vars);
  var def = PROMPTS[key], cur = getPrompt_(ss, key);
  return { key: key, name: def.name, version: pr.version, system: pr.system, user: pr.user, learned_on: cur.learned_on, note: note,
    parts: def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; }) };
}

/* =========================================================================
 * 1. lépés: közös rész és a három opció váza
 * ========================================================================= */

function plCleanBase_(p, n) {
  var refs = function (arr) { return rbRefs_(arr, n); };
  var ops = (Array.isArray(p.opciok) ? p.opciok : []).filter(function (o) { return o && anText_(o.nev, 3); }).slice(0, 3);
  if (ops.length < 3) return null;
  var seen = {}, same = false;
  var opciok = ops.map(function (o, i) {
    var m = anText_(o.modszertani_megkozelites, 160);
    var k = m.toLowerCase();
    if (seen[k]) same = true;
    seen[k] = true;
    return { kod: PL_CODES[i], nev: anText_(o.nev, 200), irany: anText_(o.irany, 500), modszertani_megkozelites: m, egy_mondatban: anText_(o.egy_mondatban, 400), forrasok: refs(o.forrasok) };
  });
  return { cim: anText_(p.cim, 200) || 'Kutatási terv', bevezetes: anText_(p.bevezetes, 1800), forrasosszefoglalo: anText_(p.forrasosszefoglalo, 1800),
    forrasosszefoglalo_forrasok: refs(p.forrasosszefoglalo_forrasok),
    kutatasi_res: (Array.isArray(p.kutatasi_res) ? p.kutatasi_res : []).filter(function (x) { return x && anText_(x.res, 5); }).slice(0, 4)
      .map(function (x) { return { res: anText_(x.res, 500), indoklas: anText_(x.indoklas, 600), forrasok: refs(x.forrasok) }; }),
    opciok: opciok, korlatok: anText_(p.korlatok, 1200), _azonos_modszer: same };
}

/**
 * args: {tpl_id, an_id (vagy a gyűjtés szűrői: topic_ids, min_rel, days, use_feed, use_sci, use_deep, only_read, max_items), constraints, model}
 */
function plBase_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a);
  var inp = plInput_(ss, s, ctx, a);
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'pl_base', plBaseVars_(ctx, inp.sources, inp.report, inp.constraints));
  var model = pickModel_(a.model, cfg.MODEL_PLAN || 'claude-sonnet-5-5', s);
  var res = callClaudeRaw_(ss, s.u, 'terv:vaz', { model: model, max_tokens: 8000, system: pr.system, messages: [{ role: 'user', content: pr.user }] });
  var p = parseJsonLoose_(res.text);
  var base = p ? plCleanBase_(p, inp.sources.length) : null;
  if (!base) throw new Error('A terv váza nem a várt szerkezetben érkezett (három opció kell)' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  var id = 'PL' + Date.now() + Math.floor(Math.random() * 100), at = nowStr_();
  var row = { pl_id: id, tpl_id: ctx.tpl_id, owner: s.u, created_at: at, an_id: inp.an_id, constraints: inp.constraints, params_json: JSON.stringify(inp.params),
    item_count: inp.sources.length, model: model, prompt_ver: pr.version, ok: true, cost_usd: res.cost, ms: res.ms };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { appendRow_(ss, 'plans', Object.assign({}, row, anCells_({ base: base, sources: inp.sources }))); } finally { lock.releaseLock(); }
  return { pl: plSummary_(row), base: base, sources: inp.sources, parts: {} };
}

/* =========================================================================
 * 2. lépés: egy opció kidolgozása
 * ========================================================================= */

function plCleanOption_(p, n) {
  var m = p.modszertan || {};
  var qs = anArr_(p.kutatasi_kerdesek, 4, 400);
  var hyp = (Array.isArray(p.hipotezisek) ? p.hipotezisek : []).filter(function (h) { return h && anText_(h.hipotezis, 5); }).slice(0, 5).map(function (h) {
    var k = Math.round(Number(h.kerdes)); return { hipotezis: anText_(h.hipotezis, 500), kerdes: k >= 1 && k <= qs.length ? k : 0 };
  });
  var seen = {};
  var src = (Array.isArray(p.indulo_forrasok) ? p.indulo_forrasok : []).map(function (x) {
    var k = Math.round(Number(x && x.forras)); return k >= 1 && k <= n && !seen[k] ? (seen[k] = true, { forras: k, mire_jo: anText_(x.mire_jo, 400) }) : null;
  }).filter(Boolean).slice(0, 6);
  var vk = p.varhato_kontribucio || {};
  return { cel: anText_(p.cel, 700), kutatasi_kerdesek: qs, hipotezisek: hyp, hipotezis_megjegyzes: anText_(p.hipotezis_megjegyzes, 500),
    modszertan: { terv: anText_(m.terv, 900), minta: anText_(m.minta, 900), adat: anText_(m.adat, 900), elemzes: anText_(m.elemzes, 900), ervenyesseg: anText_(m.ervenyesseg, 900) },
    indulo_forrasok: src,
    keresesi_iranyok: (Array.isArray(p.keresesi_iranyok) ? p.keresesi_iranyok : []).filter(function (x) { return x && anText_(x.kifejezes, 3); }).slice(0, 6)
      .map(function (x) { return { kifejezes: anText_(x.kifejezes, 160), hol: anText_(x.hol, 200), miert: anText_(x.miert, 300) }; }),
    varhato_kontribucio: { elmeleti: anText_(vk.elmeleti, 700), modszertani: anText_(vk.modszertani, 700), gyakorlati: anText_(vk.gyakorlati, 700) },
    kockazatok: (Array.isArray(p.kockazatok) ? p.kockazatok : []).filter(function (x) { return x && anText_(x.kockazat, 3); }).slice(0, 4)
      .map(function (x) { return { kockazat: anText_(x.kockazat, 400), enyhites: anText_(x.enyhites, 400) }; }),
    megvalosithatosag: PL_FEAS.indexOf(p.megvalosithatosag) >= 0 ? p.megvalosithatosag : 'kozepes', megvalosithatosag_indoklas: anText_(p.megvalosithatosag_indoklas, 500) };
}

/** Egy tárolt rész törlése (újragenerálásnál az elavult összehasonlítás eltávolítására). */
function plDropPart_(ss, id, part) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('plan_parts'), values = sh.getDataRange().getValues(), head = SCHEMA.plan_parts;
    var ci = head.indexOf('pl_id'), cp = head.indexOf('part');
    for (var i = values.length - 1; i >= 1; i--) {
      if (String(values[i][ci]) === String(id) && String(values[i][cp]) === String(part)) sh.deleteRow(i + 1);
    }
  } finally { lock.releaseLock(); }
}

/** args: {pl_id, idx: 0..2, model, refresh} */
function plOption_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var pb = plBaseOf_(ss, s, a.pl_id);
  var idx = Math.round(Number(a.idx));
  if (!(idx >= 0 && idx <= 2) || !pb.base.opciok[idx]) throw new Error('Nincs ilyen opció.');
  var part = 'opcio' + PL_CODES[idx];
  if (!a.refresh) {
    var have = plParts_(ss, pb.row.pl_id)[part];
    if (have) return { part: part, result: have };
  }
  plCheckOwner_(s, pb.row);
  var ctx = anTplCtx_(ss, { u: String(pb.row.owner), r: 'user' }, { tpl_id: pb.row.tpl_id });
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'pl_option', plOptVars_(ctx, pb, idx));
  var model = pickModel_(a.model, pb.row.model || cfg.MODEL_PLAN, s);
  var res = callClaudeRaw_(ss, s.u, 'terv:' + PL_CODES[idx], { model: model, max_tokens: 9000, system: pr.system, messages: [{ role: 'user', content: pr.user }] });
  var p = parseJsonLoose_(res.text);
  if (!p || !p.cel || !Array.isArray(p.kutatasi_kerdesek) || !p.modszertan) {
    throw new Error('A(z) ' + PL_CODES[idx] + ' opció kidolgozása nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var out = plCleanOption_(p, pb.sources.length);
  out._csonka = res.stop === 'max_tokens';
  var stored = plStorePart_(ss, pb.row.pl_id, part, s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, out);
  if (a.refresh) plDropPart_(ss, pb.row.pl_id, 'osszehasonlitas');
  return { part: part, result: stored, compare_dropped: !!a.refresh };
}

/* =========================================================================
 * 3. lépés: összehasonlítás és ajánlás
 * ========================================================================= */

/** Az összpontszámot a háttér számolja a pontokból (a modell pontjait nem írja felül, csak összegez). */
function plCleanCompare_(p) {
  var by = {};
  (Array.isArray(p.ertekelesek) ? p.ertekelesek : []).forEach(function (e) { if (e && PL_CODES.indexOf(e.kod) >= 0 && !by[e.kod]) by[e.kod] = e; });
  var ert = PL_CODES.map(function (k) {
    var e = by[k] || {}, pts = {};
    (Array.isArray(e.pontok) ? e.pontok : []).forEach(function (x) { if (x && !pts[x.szempont]) pts[x.szempont] = x; });
    var pontok = PL_CRIT.map(function (c) {
      var x = pts[c.id] || {}, v = Math.round(Number(x.pont));
      return { szempont: c.id, pont: v >= 1 && v <= 5 ? v : 3, megjegyzes: anText_(x.megjegyzes, 300), hianyzott: !(v >= 1 && v <= 5) };
    });
    return { kod: k, pontok: pontok, osszpont: pontok.reduce(function (s, x) { return s + x.pont; }, 0), erossegek: anArr_(e.erossegek, 4, 300), gyengesegek: anArr_(e.gyengesegek, 4, 300) };
  });
  var top = Math.max.apply(null, ert.map(function (e) { return e.osszpont; }));
  var leaders = ert.filter(function (e) { return e.osszpont === top; }).map(function (e) { return e.kod; });
  var aj = p.ajanlas || {};
  var chosen = PL_CODES.indexOf(aj.valasztott_kod) >= 0 ? aj.valasztott_kod : leaders[0];
  return { ertekelesek: ert, szempontok: PL_CRIT, legtobb_pont: leaders,
    ajanlas: { valasztott_kod: chosen, indoklas: anText_(aj.indoklas, 1500), mikor_mas: anText_(aj.mikor_mas, 800), kombinacio: anText_(aj.kombinacio, 600),
      elter_az_osszponttol: leaders.indexOf(chosen) < 0 } };
}

/** args: {pl_id, model, refresh}: mind a három opció kidolgozása után. */
function plCompare_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var pb = plBaseOf_(ss, s, a.pl_id);
  var parts = plParts_(ss, pb.row.pl_id);
  if (!a.refresh && parts.osszehasonlitas) return { part: 'osszehasonlitas', result: parts.osszehasonlitas };
  var ops = [];
  pb.base.opciok.forEach(function (o, i) { var p = parts['opcio' + PL_CODES[i]]; if (p) ops.push(plOptDigest_(o, p.content)); });
  if (ops.length < 3) throw new Error('Az összehasonlításhoz előbb mind a három opció kidolgozásának el kell készülnie.');
  plCheckOwner_(s, pb.row);
  var ctx = anTplCtx_(ss, { u: String(pb.row.owner), r: 'user' }, { tpl_id: pb.row.tpl_id });
  var cfg = config_(ss);
  var vars = plBaseVars_(ctx, pb.sources, pb.report, pb.row.constraints);
  vars.opciok = ops.join('\n');
  vars.szempontok = PL_CRIT.map(function (c) { return c.id + ': ' + c.label; }).join('; ');
  var pr = renderPrompt_(ss, 'pl_compare', vars);
  var model = pickModel_(a.model, pb.row.model || cfg.MODEL_PLAN, s);
  var res = callClaudeRaw_(ss, s.u, 'terv:osszehasonlitas', { model: model, max_tokens: 6000, system: pr.system, messages: [{ role: 'user', content: pr.user }] });
  var p = parseJsonLoose_(res.text);
  if (!p || !Array.isArray(p.ertekelesek) || !p.ajanlas) {
    throw new Error('Az összehasonlítás nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra.');
  }
  var out = plCleanCompare_(p);
  out._csonka = res.stop === 'max_tokens';
  var stored = plStorePart_(ss, pb.row.pl_id, 'osszehasonlitas', s, { model: model, prompt_ver: pr.version, cost: res.cost, ms: res.ms }, out);
  return { part: 'osszehasonlitas', result: stored };
}

/* =========================================================================
 * Olvasás, lista
 * ========================================================================= */

/** args: {pl_id}. A terv, a forráslista és minden kész rész. Nem hív modellt. */
function plGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = plRead_(ss, s, a.pl_id), c = anJoin_(row);
  return { pl: plSummary_(row), base: c.base || null, sources: c.sources || [], parts: plParts_(ss, row.pl_id) };
}

function plList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, items: [] };
  var id = String(o.row.tpl_id);
  var done = {};
  readTable_(ss, 'plan_parts').forEach(function (r) { (done[r.pl_id] = done[r.pl_id] || {})[r.part] = true; });
  var rows = readTable_(ss, 'plans').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.created_at) < String(y.created_at) ? 1 : -1; }).slice(0, 30);
  return { owner: o.who, readonly: o.who !== s.u, items: rows.map(function (r) {
    var c = anJoin_(r), x = plSummary_(r);
    x.cim = (c.base && c.base.cim) || '';
    x.parts = done[r.pl_id] || {};
    return x;
  }) };
}
