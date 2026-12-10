// Elemzés és Kutatási terv (Elemzes.gs, Terv.gs) háttérteszt: szimulált Apps Script, hamis Anthropic-végponttal.
const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = ['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Feed.gs', 'Sci.gs', 'Melyfuras.gs', 'Elemzes.gs', 'Terv.gs'].map(f => SRC + '/' + f);

let serverClaude = 0, claudeLog = [];
function sourcesOf(u) {
  const out = {};
  [...u.matchAll(/^\[(\d+)\] Típus: ([^|]+?) \|/gm)].forEach(m => { out[Number(m[1])] = /tudományos/.test(m[2]) ? 'tud' : (/mély/.test(m[2]) ? 'mely' : 'hir'); });
  return out;
}
function claudeBody(p) {
  const sys = String(p.system || ''), u = String((p.messages[0] || {}).content || '');
  claudeLog.push({ sys, u, model: p.model, max: p.max_tokens });
  let obj;
  if (/mélyebben elemzel néhány kiválasztott/.test(sys)) {
    const n = (u.match(/^\[\d+\] Típus:/gm) || []).length;
    obj = { cim: 'Mélyfúrás teszt', osszegzes: 'Összegzés.',
      tetelek: [{ forras: 1, kivonat: 'K1', kulcsallitasok: ['a', 'b'], bizonyitek: 'szöveg', miert_fontos: 'm' }, { forras: 1, kivonat: 'dupla', kulcsallitasok: [], bizonyitek: '', miert_fontos: '' },
        { forras: 9, kivonat: 'nincs ilyen', kulcsallitasok: [], bizonyitek: '', miert_fontos: '' }, { forras: n, kivonat: 'Kn', kulcsallitasok: ['c'], bizonyitek: 'absztrakt', miert_fontos: 'm' }],
      osszevetes: { egyezesek: ['E1'], ellentmondasok: [] },
      kapcsolodo_forrasok: [{ cim: 'Talált', url: 'https://web.example/a', kiado: 'W', datum: '2026-11-01', mire_jo: 'adat' }, { cim: 'Kitalált', url: 'https://web.example/nincs', kiado: 'X', datum: '', mire_jo: 'x' },
        { cim: 'Saját tétel', url: 'https://news.example/' + (u.match(/news\.example\/\d+/) || ['x'])[0].split('/')[1], kiado: 'Y', datum: '', mire_jo: 'dup' }],
      kutatasi_valtozok: [{ valtozo: 'Promóció', szerep: 'magyarazo', meres: 'heti adat', forras: [1, 77] }, { valtozo: 'promóció', szerep: 'fuggo', meres: 'dupla', forras: [] }, { valtozo: 'Ár', szerep: 'furcsa', meres: 'ár', forras: [n] }],
      nyitott_kerdesek: ['Mi van, ha?'], korlatok: 'Korlát.' };
    if (p.tools) return { content: [{ type: 'web_search_tool_result', tool_use_id: 'x', content: [{ type: 'web_search_result', url: 'https://web.example/a', title: 't' }] }, { type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 2000 } };
  } else if (/Kutatásmódszertani tanácsadó vagy\. Gyakorló vezetőket/.test(sys)) {
    obj = { temakorok: [
      { nev: 'Keresletelőrejelzés', leiras: 'Gépi tanulásos modellek.', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['keresletelőrejelzés'], kereses_en: ['demand forecasting'], openalex: ['demand forecasting retail'], kizarasok: [] },
      { nev: 'Saját márka', leiras: 'Árazás és saját márkás termékek.', kapcsolat_a_temahoz: 'k', tempo: 'gyors', kereses_hu: ['saját márka'], kereses_en: ['private label'], openalex: ['private label'], kizarasok: [] },
      { nev: 'Üres téma', leiras: 'Nincs hozzá adat.', kapcsolat_a_temahoz: 'k', tempo: 'gyors', kereses_hu: ['üres'], kereses_en: ['empty'], openalex: [], kizarasok: [] }], megjegyzes: '' };
  } else if (/Kutatási elemző és témavezetői tanácsadó vagy/.test(sys)) {
    const src = sourcesOf(u), hir = Object.keys(src).filter(k => src[k] === 'hir').map(Number), tud = Object.keys(src).filter(k => src[k] === 'tud').map(Number);
    const tids = [...u.matchAll(/^(K[0-9a-f]+) \| /gm)].map(m => m[1]);
    obj = { cim: 'Elemzés teszt', helyzetkep: 'Helyzetkép.',
      temakorok: [{ temakor_id: tids[0], megallapitasok: [{ megallapitas: 'M1', forrasok: [hir[0], 99, hir[0]] }], trend: 'Egyforrású trend', trend_forrasok: [hir[0]] },
        { temakor_id: 'NEMLÉTEZŐ', megallapitasok: [{ megallapitas: 'X', forrasok: [1] }], trend: '', trend_forrasok: [] },
        { temakor_id: tids[1] || tids[0], megallapitasok: [{ megallapitas: 'M2', forrasok: [hir[1] || hir[0]] }], trend: 'Kétforrású trend', trend_forrasok: [hir[0], hir[1] || hir[0], tud[0]] }],
      szakirodalmi_kep: { konszenzus: [{ allitas: 'Egyezés', forrasok: [hir[0], tud[0]] }], vitak: [], kutatasi_res: [{ res: 'Rés', indoklas: 'Mert.', forrasok: [tud[0], 777] }] },
      doktori_temanak: [{ szempont: 'Ssz1', jelentes: 'Jelentés.', hir_forrasok: [tud[0], hir[0]], tud_forrasok: [tud[0], hir[0]] }, { szempont: 'üres', jelentes: '', hir_forrasok: [], tud_forrasok: [] }],
      olvasasi_javaslat: { elso: [{ forras: hir[0], indoklas: 'I', mit_keress: 'M' }, { forras: tud[0], indoklas: 'I', mit_keress: 'M' }],
        modszertani: [{ forras: hir[0], indoklas: 'hír nem módszertani', mit_keress: '' }, { forras: tud[1], indoklas: 'I', mit_keress: 'M' }],
        figyelendo: [{ forras: tud[1], indoklas: 'cikk nem figyelendő hír', mit_keress: '' }, { forras: hir[1], indoklas: 'I', mit_keress: 'M' }],
        kesobb: [{ forras: 99, indoklas: 'nincs ilyen', mit_keress: '' }] },
      korlatok: 'Korlátok.' };
  } else if (/kutatásmódszertani tanácsadó vagy\. Egy gyakorló vezető/.test(sys) && /közös részét és három/.test(u)) {
    obj = { cim: 'Terv teszt', bevezetes: 'Bevezetés.', forrasosszefoglalo: 'Összefoglaló.', forrasosszefoglalo_forrasok: [1, 2, 99],
      kutatasi_res: [{ res: 'Rés 1', indoklas: 'Ok.', forrasok: [1, 88] }],
      opciok: [{ kod: 'X', nev: 'Promóció és pontosság', irany: 'I1', modszertani_megkozelites: 'panel-ökonometria', egy_mondatban: 'E1', forrasok: [1] },
        { nev: 'Vezetői döntések', irany: 'I2', modszertani_megkozelites: 'Többszörös esettanulmány', egy_mondatban: 'E2', forrasok: [2] },
        { nev: 'Készletezési szimuláció', irany: 'I3', modszertani_megkozelites: 'Ágensalapú szimuláció', egy_mondatban: 'E3', forrasok: [] },
        { nev: 'Negyedik, elhagyandó', irany: 'I4', modszertani_megkozelites: 'x', egy_mondatban: 'E4', forrasok: [] }], korlatok: 'Korlát.' };
    if (/EGYFORMA/.test(u)) { obj.opciok[1].modszertani_megkozelites = 'Panel-ökonometria'; }
    if (/KEVESOPCIO/.test(u)) obj.opciok = obj.opciok.slice(0, 2);
  } else if (/kutatásmódszertani tanácsadó vagy\. Egy gyakorló vezető/.test(sys) && /dolgozd ki a\(z\) ([ABC]) opciót/.test(u)) {
    const kod = u.match(/dolgozd ki a\(z\) ([ABC]) opciót/)[1];
    obj = { cel: 'Cél ' + kod, kutatasi_kerdesek: ['K1', 'K2', 'K3', 'K4', 'K5'],
      hipotezisek: [{ hipotezis: 'H1', kerdes: 2 }, { hipotezis: 'H2', kerdes: 9 }, { hipotezis: '', kerdes: 1 }], hipotezis_megjegyzes: '',
      modszertan: { terv: 'T', minta: 'M', adat: 'A', elemzes: 'E', ervenyesseg: 'V' },
      indulo_forrasok: [{ forras: 1, mire_jo: 'keret' }, { forras: 1, mire_jo: 'duplikált' }, { forras: 99, mire_jo: 'kitalált' }, { forras: 2, mire_jo: 'adat' }],
      keresesi_iranyok: [{ kifejezes: 'k1', hol: 'h', miert: 'm' }, { kifejezes: '', hol: 'x', miert: 'y' }],
      varhato_kontribucio: { elmeleti: 'e', modszertani: 'm', gyakorlati: 'g' }, kockazatok: [{ kockazat: 'R', enyhites: 'E' }],
      megvalosithatosag: kod === 'C' ? 'nehez' : 'furcsa', megvalosithatosag_indoklas: 'ind' };
  } else if (/hasonlítsd össze a három kutatási opciót/.test(u)) {
    const mk = (kod, pts) => ({ kod, pontok: ['ujdonsag', 'modszer', 'adat', 'ido', 'kockazat', 'illeszkedes'].map((s, i) => ({ szempont: s, pont: pts[i], megjegyzes: 'm' })), erossegek: ['e'], gyengesegek: ['gy'] });
    obj = { ertekelesek: [mk('A', [5, 4, 4, 3, 3, 5]), mk('B', [3, 3, 3, 3, 3, 3]), { kod: 'C', pontok: [{ szempont: 'ujdonsag', pont: 9, megjegyzes: 'x' }], erossegek: [], gyengesegek: [] }],
      ajanlas: { valasztott_kod: /CVALASZT/.test(u) ? 'C' : 'A', indoklas: 'Mert.', mikor_mas: 'Ha más.', kombinacio: '' } };
  } else throw new Error('ismeretlen prompt: ' + sys.slice(0, 100));
  return { content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 1500 } };
}

const ARTICLE = '<html><article>' + Array.from({ length: 8 }, (_, i) => '<p>Ez a(z) ' + i + '. bekezdés a cikkből, elég hosszú ahhoz, hogy a szövegkinyerő megtartsa a tartalmat.</p>').join('') + '</article></html>';
let articleFetches = 0;
const env = makeEnv(files, (kind, url, opt) => {
  if (!/anthropic/.test(url)) { articleFetches++; return { getResponseCode: () => 200, getContentText: () => ARTICLE, getHeaders: () => ({ 'Content-Type': 'text/html' }) }; }
  serverClaude++; const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) }; });
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
/** A böngésző szerepe: a {__need} lépéseket kiszolgálja, és újraindítja a műveletet. */
function run(action, token, args) {
  const r = [];
  for (let k = 0; k < 12; k++) {
    const d = ok(P(action, token, Object.assign({}, args, { _r: r })));
    if (!d || !d.__need) return d;
    r.push({ kind: 'claude', status: 200, ms: 800, body: claudeBody(d.__need.payload) });
  }
  throw new Error('túl sok lépés');
}
function runErr(action, token, args) {
  const r = [];
  for (let k = 0; k < 12; k++) {
    const x = P(action, token, Object.assign({}, args, { _r: r }));
    if (!x.ok) return x.error;
    if (!x.data || !x.data.__need) throw new Error('nem várt siker');
    r.push({ kind: 'claude', status: 200, ms: 800, body: claudeBody(x.data.__need.payload) });
  }
  throw new Error('túl sok lépés');
}

ok(P('setup', null, { username: 'admin', display_name: 'A', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
ok(P('addUser', A, { username: 'hal1', display_name: 'H1', role: 'felhasznalo', password: 'jelszo123456' }));
ok(P('addUser', A, { username: 'hal2', display_name: 'H2', role: 'felhasznalo', password: 'jelszo123456' }));
const H1 = ok(P('login', null, { username: 'hal1', password: 'jelszo123456' })).token;
const H2 = ok(P('login', null, { username: 'hal2', password: 'jelszo123456' })).token;

// --- sablon nélkül
let m = ok(P('anMeta', H1, {})); assert.equal(m.tpl, null); assert.equal(m.defaultModel, 'claude-sonnet-5-5');
assert.equal(m.defaults.minRel, 3); assert.equal(m.defaults.days, 14); assert.equal(m.defaults.max, 60); assert.equal(m.minSources, 3);
assert.deepEqual(m.readCats.map(c => c.id), ['elso', 'modszertani', 'figyelendo', 'kesobb']);
assert.match(P('anRun', H1, {}).error, /Nincs aktív sablonod/);
assert.match(P('anStats', H1, {}).error, /Nincs aktív sablonod/);
assert.match(P('plBase', H1, {}).error, /Nincs aktív sablonod/);

const F = { nev: 'Dok', terulet: 'kiskereskedelem', szerep: 'kutató', tema: 'AI keresletelőrejelzés', kulcsfogalmak: 'gépi tanulás; keresletelőrejelzés; demand forecasting', nem_erdekli: 'e-sport', foldrajz: 'EU', nyelvek: ['hu', 'en'], forrasszam: 10 };
const tpl = ok(P('tplSave', H1, { fields: F })).items[0];
assert.match(P('anRun', H1, { tpl_id: tpl.tpl_id }).error, /nincs témakörterv/);
const T = run('tplPlan', H1, { tpl_id: tpl.tpl_id }).tpl.plan.temakorok;
assert.equal(T.length, 3);
const ss = env.db_(), TODAY = env.todayStr_(), D = n => env.shiftDate_(TODAY, -n);

m = ok(P('anMeta', H1, {})); assert.equal(m.tpl.topics.length, 3); assert.equal(m.tpl.has_plan, true);

// --- adatok betöltése (a gyűjtés és az AI-értékelés eredményét utánozva)
let seq = 0;
const feed = (topic, o) => env.appendRow_(ss, 'feed', Object.assign({ feed_id: 'F' + (++seq), tpl_id: tpl.tpl_id, owner: 'hal1', topic_id: topic.id, topic_name: topic.nev, title: 'Hír ' + seq, source_name: 'Kiadó ' + seq,
  url: 'https://news.example/' + seq, published: D(2), lang: 'hu', ai_rel: 4, ai_reason: 'indok ' + seq, ai_why: 'miért ' + seq, status: 'aktiv', snippet: 'kivonat ' + seq, src: 'bing' }, o));
const sci = (topic, o, ai) => env.appendRow_(ss, 'sci', Object.assign({ sci_id: 'S' + (++seq), tpl_id: tpl.tpl_id, owner: 'hal1', topic_id: topic.id, topic_name: topic.nev, oa_id: 'W' + seq, doi: '10.1/x' + seq, title: 'Cikk ' + seq,
  authors: 'A; B; C; D', venue: 'Folyóirat', year: 2024, pub_date: '2024-03-01', status: 'aktiv', rank: seq, ai_rel: 4,
  ai_json: JSON.stringify(Object.assign({ cim_hu: 'Magyar cikk ' + seq, osszefoglalo: 'Összefoglaló ' + seq, miert_fontos: 'Fontos', kutatasi_cel: 'Cél', adat_modszertan: 'Panel', fobb_megallapitasok: '8 százalék', nem_derul_ki: ['minta'] }, ai || {})) }, o));
feed(T[0], { title: 'Olvasott hír', ai_title_hu: 'Magyar olvasott hír', ai_rel: 5, deep_ok: 'igen', deep_url: 'https://orig.example/a', deep_summary: 'Olvasott összefoglaló' });
feed(T[0], {});                                   // értékelt, nem olvasott
feed(T[0], { ai_rel: '' });                       // nincs értékelve
feed(T[0], { ai_rel: 2 });                        // küszöb alatt
feed(T[0], { published: D(40) });                 // időablakon kívül
feed(T[0], { status: 'elvetett' });               // elvetett: nem számít bele
feed(T[1], { ai_rel: 3 });
feed(T[1], { owner: 'hal2' });                    // más hallgatóé
feed(T[2], { ai_rel: 5 });                        // más témakör
sci(T[0], {});
sci(T[0], { ai_rel: 5 }, { osszefoglalo: 'Nagyon fontos cikk' });
sci(T[0], { ai_rel: '', ai_json: '' });           // nincs értékelve
sci(T[1], { ai_rel: 3, doi: '', oa_url: 'https://oa.example/q' });
sci(T[0], { ai_rel: 3, abstract: '' }, { absztrakt_nelkul: true, osszefoglalo: '', miert_fontos: '' });
env.appendRow_(ss, 'news', { news_id: 'N1', tpl_id: tpl.tpl_id, owner: 'hal1', topic_id: T[1].id, topic_name: T[1].nev, url: 'https://deep.example/n1', source_name: 'Mély kiadó', title: 'Mély hír', published: D(3),
  date_uncertain: 'FALSE', summary: 'Mély összefoglaló', why: 'mély miért', relevance: 4, status: 'aktiv' });

// --- statisztika
let st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id }));
assert.deepEqual([st.feed.total, st.feed.used, st.feed.unrated, st.feed.low, st.feed.old], [7, 4, 1, 1, 1], JSON.stringify(st.feed));
assert.deepEqual([st.sci.total, st.sci.used, st.sci.unrated], [5, 4, 1], JSON.stringify(st.sci));
assert.equal(st.news.total, 0, 'mély keresés alapból nincs bekapcsolva');
assert.equal(st.used, 8, 'a topic_ids nélküli kérés az összes bekapcsolt témakört használja: ' + st.used);
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id], use_deep: true, use_sci: false }));
assert.deepEqual([st.feed.total, st.feed.used], [5, 2], 'csak a T0 hírei: olvasott + értékelt (az elvetett nem számít)'); assert.equal(st.sci.total, 0); assert.equal(st.used, 2);
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[1].id], use_deep: true, use_sci: false, use_feed: false }));
assert.equal(st.news.used, 1); assert.equal(st.used, 1); assert.equal(st.items[0].kind, 'mely');
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id], use_sci: false, only_read: true }));
assert.deepEqual([st.feed.used, st.feed.unread], [1, 1]);
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id], use_sci: false, min_rel: 2, days: 60 }));
assert.deepEqual([st.feed.used, st.feed.low, st.feed.old], [4, 0, 0], 'küszöb 2 és 60 napos ablak: ' + JSON.stringify(st.feed));
assert.match(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: ['NINCS'] }).error, /legalább egy bekapcsolt témakört/);
// másik hallgató nem látja az anyagot
assert.match(P('anStats', H2, { tpl_id: tpl.tpl_id }).error, /A sablon nem található/);

// --- előnézet: pontosan ez menne a modellnek
let pv = ok(P('anPreview', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id, T[1].id] }));
assert.equal(pv.key, 'an_report'); assert.equal(pv.parts.length, 7); assert.equal(pv.parts[6].locked, true);
assert.match(pv.system, /Kutatási elemző és témavezetői tanácsadó vagy/); assert.match(pv.user, /Forráslista \(\d+ tétel\)/);
assert.match(pv.user, /\[1\] Típus: hír \(napi hírfolyam\)/); assert.match(pv.user, /Cím: Magyar olvasott hír \(eredeti: Olvasott hír\)/);
assert.match(pv.user, /Alap: a cikk szövege alapján/); assert.match(pv.user, /Kivonat: Olvasott összefoglaló/);
assert.match(pv.user, /Típus: tudományos cikk/); assert.match(pv.user, /Alap: absztrakt nélkül, csak a cím alapján/);
assert.ok(!/nincs értékelve|Hír 3\b/.test(pv.user), 'az értékeletlen és az elvetett tétel nincs benne');
assert.ok(!/em dash/.test(pv.user) && /Ne használj gondolatjelet/.test(pv.system));
assert.match(pv.user, new RegExp('^' + T[0].id + ' \\| Keresletelőrejelzés', 'm'));
assert.equal(serverClaude, 0); assert.equal(claudeLog.length >= 1, true);
claudeLog = [];

// --- elemzés hallgatóként (saját kulcs): a szerver nem hív modellt
const ANARGS = { tpl_id: tpl.tpl_id, topic_ids: [T[0].id, T[1].id], use_deep: true };
let r0 = ok(P('anRun', H1, ANARGS)); assert.ok(r0.__need && r0.__need.kind === 'claude', 'első lépés: a böngésző hívja a modellt'); assert.equal(serverClaude, 0);
assert.equal(env.table('analyses').length, 0, 'a modellhívás előtt nincs írás');
let an = run('anRun', H1, ANARGS);
assert.equal(serverClaude, 0);
assert.equal(an.an.item_count, an.sources.length); assert.equal(an.sources[0].n, 1);
const kinds = an.sources.map(x => x.kind); assert.deepEqual(kinds, kinds.slice().sort((a, b) => ({ hir: 0, mely: 1, tud: 2 })[a] - ({ hir: 0, mely: 1, tud: 2 })[b]), 'hírek, mély, tudományos sorrend');
assert.deepEqual(an.sources.map(x => x.n), an.sources.map((x, i) => i + 1));
const hirN = an.sources.filter(x => x.kind === 'hir').map(x => x.n), tudN = an.sources.filter(x => x.kind === 'tud').map(x => x.n);
assert.ok(hirN.length >= 2 && tudN.length >= 2, 'van elég hír és cikk: ' + kinds);
const rep = an.report;
assert.equal(rep.cim, 'Elemzés teszt'); assert.equal(rep.helyzetkep, 'Helyzetkép.');
assert.equal(rep.temakorok.length, 2, 'ismeretlen témakör kiesik'); assert.equal(rep.temakorok[0].temakor, 'Keresletelőrejelzés');
assert.deepEqual(rep.temakorok[0].megallapitasok[0].forrasok, [hirN[0]], 'a 99 és az ismétlés kiesik');
assert.equal(rep.temakorok[0].trend, '', 'egyforrású trend elvetve'); assert.equal(rep.temakorok[0]._trend_elvetve, true);
assert.equal(rep.temakorok[1].trend, 'Kétforrású trend'); assert.equal(rep.temakorok[1].trend_forrasok.length, 3);
assert.deepEqual(rep.szakirodalmi_kep.konszenzus[0].forrasok, [tudN[0]], 'a konszenzus csak tudományos forrásra hivatkozhat');
assert.deepEqual(rep.szakirodalmi_kep.kutatasi_res[0].forrasok, [tudN[0]], 'a 777 kiesik');
assert.equal(rep.doktori_temanak.length, 1); assert.deepEqual(rep.doktori_temanak[0].hir_forrasok, [hirN[0]]); assert.deepEqual(rep.doktori_temanak[0].tud_forrasok, [tudN[0]]);
const rj = rep.olvasasi_javaslat;
assert.deepEqual(rj.elso.map(x => x.forras), [hirN[0], tudN[0]]);
assert.deepEqual(rj.modszertani.map(x => x.forras), [tudN[1]], 'a hír nem lehet módszertani, és egy forrás csak egyszer szerepelhet');
assert.deepEqual(rj.figyelendo.map(x => x.forras), [hirN[1]], 'a cikk nem lehet figyelendő hír');
assert.deepEqual(rj.kesobb, []); assert.equal(rep._elvetett_olvasasi, 3);
assert.equal(an.an.model, 'claude-sonnet-5-5'); assert.ok(an.an.cost_usd >= 0); assert.equal(an.an.params.use_deep, true); assert.deepEqual(an.an.params.topic_ids, [T[0].id, T[1].id]);
assert.equal(claudeLog.length >= 1, true); assert.equal(claudeLog[claudeLog.length - 1].model, 'claude-sonnet-5-5'); assert.equal(claudeLog[claudeLog.length - 1].max, 14000);
let g = ok(P('anGet', H1, { an_id: an.an.an_id }));
assert.deepEqual(g.report, rep); assert.equal(g.sources.length, an.sources.length); assert.equal(g.sources[0].url.length > 0, true);
assert.match(g.sources.find(x => x.kind === 'hir' && x.title === 'Magyar olvasott hír').url, /^https:\/\/orig\.example\/a$/, 'olvasott hírnél az eredeti cikk linkje');
assert.match(g.sources.find(x => x.kind === 'tud').url, /^https:\/\/doi\.org\//);
let L = ok(P('anList', H1, {})); assert.equal(L.items.length, 1); assert.equal(L.items[0].cim, 'Elemzés teszt'); assert.equal(L.items[0].an_id, an.an.an_id);
// jogosultság: más hallgató nem, az admin igen
assert.match(P('anGet', H2, { an_id: an.an.an_id }).error, /nem található/);
assert.equal(ok(P('anGet', A, { an_id: an.an.an_id })).report.cim, 'Elemzés teszt');
assert.equal(ok(P('anList', H2, {})).items.length, 0);

// kevés forrás
assert.match(runErr('anRun', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[2].id] }), /legalább 3 AI-val értékelt forrás/);
assert.match(runErr('anRun', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id], min_rel: 5, use_sci: false, days: 1 }), /legalább 3/);
assert.equal(env.table('analyses').length, 1);

// admin a szerverkulccsal is futtat (saját anyaga nincs, ezért hibát vár), a modell kérhető
assert.match(P('anRun', A, {}).error, /Nincs aktív sablonod/);

// forráskorlát
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, max_items: 10 })); assert.ok(st.used <= 10);
st = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, max_items: 10, min_rel: 1, days: 60, use_deep: true }));
assert.equal(st.used, 10, 'a felső korlát 10 tétel (alsó határ is 10): ' + st.used); assert.ok(st.cut > 0, 'levágott tételek jelezve: ' + st.cut);
assert.deepEqual([...new Set(st.items.map(x => x.topic))].length >= 2, true, 'a levágás a témakörök között váltogat');

// --- Kutatási terv elemzésből
const CONS = 'Három év, munka mellett. Saját adat nincs, interjúk lehetségesek.';
let pvb = ok(P('plPreview', H1, { key: 'pl_base', tpl_id: tpl.tpl_id, an_id: an.an.an_id, constraints: CONS }));
assert.equal(pvb.parts.length, 7); assert.match(pvb.user, /Három év, munka mellett/); assert.match(pvb.user, /Helyzetkép: Helyzetkép\./); assert.match(pvb.user, /Forráslista \(\d+ tétel/);
assert.match(pvb.user, /Trend: Kétforrású trend \[/);
assert.match(P('plPreview', H1, { key: 'pl_base', tpl_id: tpl.tpl_id, an_id: 'NINCS' }).error, /nem található/);
assert.match(P('plBase', H2, { tpl_id: tpl.tpl_id, an_id: an.an.an_id }).error, /A sablon nem található/);
claudeLog = []; serverClaude = 0;
let pl = run('plBase', H1, { tpl_id: tpl.tpl_id, an_id: an.an.an_id, constraints: CONS });
assert.equal(serverClaude, 0); assert.equal(pl.sources.length, an.sources.length); assert.deepEqual(pl.sources.map(x => x.n), an.sources.map(x => x.n), 'a számozás az elemzésével egyezik');
assert.equal(pl.pl.an_id, an.an.an_id); assert.equal(pl.pl.constraints, CONS);
assert.equal(pl.base.opciok.length, 3); assert.deepEqual(pl.base.opciok.map(o => o.kod), ['A', 'B', 'C']); assert.equal(pl.base.opciok[0].nev, 'Promóció és pontosság');
assert.deepEqual(pl.base.forrasosszefoglalo_forrasok, [1, 2], '99 kiesik'); assert.deepEqual(pl.base.kutatasi_res[0].forrasok, [1]); assert.equal(pl.base._azonos_modszer, false);
assert.equal(claudeLog[claudeLog.length - 1].max, 8000);
assert.ok(!/ A, B, C | X /.test(JSON.stringify(pl.base.opciok.map(o => o.kod))));
// kevés opció
assert.match(runErr('plBase', H1, { tpl_id: tpl.tpl_id, an_id: an.an.an_id, constraints: 'KEVESOPCIO' }), /három opció kell/);
// azonos módszer jelzése
const plSame = run('plBase', H1, { tpl_id: tpl.tpl_id, an_id: an.an.an_id, constraints: 'EGYFORMA' }); assert.equal(plSame.base._azonos_modszer, true);
assert.equal(env.table('plans').length, 2);

// opciók
assert.match(P('plOption', H1, { pl_id: pl.pl.pl_id, idx: 5 }).error, /Nincs ilyen opció/);
assert.match(P('plCompare', H1, { pl_id: pl.pl.pl_id }).error, /mind a három opció/);
const pvo = ok(P('plPreview', H1, { key: 'pl_option', tpl_id: tpl.tpl_id, pl_id: pl.pl.pl_id, idx: 1 }));
assert.match(pvo.user, /dolgozd ki a\(z\) B opciót/); assert.match(pvo.user, /Az opció neve: Vezetői döntések/); assert.match(pvo.user, /A másik két opció .*A \| Promóció és pontosság \| panel-ökonometria/);
assert.match(pvo.user, /Bevezetés: Bevezetés\./); assert.match(pvo.user, /Három év, munka mellett/); assert.equal(pvo.parts.length, 7);
const opt = [];
for (let i = 0; i < 3; i++) { const o = run('plOption', H1, { pl_id: pl.pl.pl_id, idx: i }); assert.equal(o.part, 'opcio' + 'ABC'[i]); assert.equal(o.result.cached, false); opt.push(o.result.content); }
assert.equal(serverClaude, 0);
const c0 = opt[0];
assert.equal(c0.kutatasi_kerdesek.length, 4, 'legfeljebb 4 kérdés'); assert.deepEqual(c0.hipotezisek.map(h => [h.hipotezis, h.kerdes]), [['H1', 2], ['H2', 0]], 'érvénytelen kérdéshivatkozás nullázva, üres hipotézis kiesik');
assert.deepEqual(c0.indulo_forrasok.map(x => x.forras), [1, 2], 'a kitalált (99) és az ismételt forrás kiesik');
assert.equal(c0.keresesi_iranyok.length, 1); assert.equal(c0.megvalosithatosag, 'kozepes', 'ismeretlen érték középre'); assert.equal(opt[2].megvalosithatosag, 'nehez');
assert.deepEqual(Object.keys(c0.modszertan), ['terv', 'minta', 'adat', 'elemzes', 'ervenyesseg']);
const cached = run('plOption', H1, { pl_id: pl.pl.pl_id, idx: 0 }); assert.equal(cached.result.cached, true, 'a kész rész gyorsítótárból jön');
assert.match(P('plOption', H2, { pl_id: pl.pl.pl_id, idx: 0, refresh: true }).error, /nem található/);

// összehasonlítás
const cmp = run('plCompare', H1, { pl_id: pl.pl.pl_id });
const ce = cmp.result.content;
assert.deepEqual(ce.ertekelesek.map(e => e.kod), ['A', 'B', 'C']); assert.equal(ce.ertekelesek[0].osszpont, 24); assert.equal(ce.ertekelesek[1].osszpont, 18);
assert.equal(ce.ertekelesek[2].osszpont, 18, 'C: az érvénytelen (9) és a hiányzó pontok 3-asként számolnak');
assert.equal(ce.ertekelesek[2].pontok.filter(p => p.hianyzott).length, 6, 'érvénytelen vagy hiányzó pontok jelölve');
assert.equal(ce.ajanlas.valasztott_kod, 'A'); assert.deepEqual(ce.legtobb_pont, ['A']); assert.equal(ce.ajanlas.elter_az_osszponttol, false);
assert.equal(ce.szempontok.length, 6);
let cmpCached = run('plCompare', H1, { pl_id: pl.pl.pl_id }); assert.equal(cmpCached.result.cached, true);
// opció újragenerálása érvényteleníti az összehasonlítást
const re = run('plOption', H1, { pl_id: pl.pl.pl_id, idx: 1, refresh: true }); assert.equal(re.compare_dropped, true);
let pg = ok(P('plGet', H1, { pl_id: pl.pl.pl_id })); assert.equal(pg.parts.osszehasonlitas, undefined); assert.ok(pg.parts.opcioA && pg.parts.opcioB && pg.parts.opcioC);
assert.equal(env.table('plan_parts').filter(r => r.pl_id === pl.pl.pl_id && r.part === 'opcioB').length, 1, 'újragenerálás után részenként egy sor');
// eltérő ajánlás jelzése
const plC = run('plBase', H1, { tpl_id: tpl.tpl_id, an_id: an.an.an_id, constraints: 'CVALASZT' });
for (let i = 0; i < 3; i++) run('plOption', H1, { pl_id: plC.pl.pl_id, idx: i });
const cmpC = run('plCompare', H1, { pl_id: plC.pl.pl_id }).result.content;
assert.equal(cmpC.ajanlas.valasztott_kod, 'C'); assert.equal(cmpC.ajanlas.elter_az_osszponttol, true, 'ha az ajánlás nem a legtöbb pontú, jelezve');
// lista, olvasás, jogosultság
const pls = ok(P('plList', H1, {})); assert.equal(pls.items.length, 3); assert.equal(pls.items[0].cim, 'Terv teszt'); assert.ok(pls.items.some(x => x.parts.osszehasonlitas));
assert.equal(ok(P('plGet', A, { pl_id: pl.pl.pl_id })).base.cim, 'Terv teszt'); assert.match(P('plGet', H2, { pl_id: pl.pl.pl_id }).error, /nem található/); assert.equal(ok(P('plList', H2, {})).items.length, 0);
const pvc = ok(P('plPreview', H1, { key: 'pl_compare', tpl_id: tpl.tpl_id, pl_id: pl.pl.pl_id }));
assert.match(pvc.user, /Az opciók:/); assert.match(pvc.system, /ujdonsag: Elméleti újdonság/); assert.equal(pvc.parts.length, 7);

// --- terv közvetlenül a gyűjtésből (elemzés nélkül)
const plD = run('plBase', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id, T[1].id], constraints: '' });
assert.equal(plD.pl.an_id, ''); assert.ok(plD.sources.length >= 3); assert.match(claudeLog[claudeLog.length - 1].u, /nincs \(a tervet közvetlenül a gyűjtött forrásokból készíted\)/);
assert.match(claudeLog[claudeLog.length - 1].u, /megszorításai \(idő, adat, szerep\): nincs megadva/);
assert.match(runErr('plBase', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[2].id] }), /legalább 3 AI-val értékelt forrás/);
// a másik hallgató elemzésére nem lehet tervet építeni
assert.match(P('plBase', H1, { tpl_id: tpl.tpl_id, an_id: 'NINCS' }).error, /nem található/);

// --- Mélyfúrás
const feedItems = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, topic_ids: [T[0].id, T[1].id] })).items;
assert.ok(feedItems.every(x => x.ref), 'a statisztika tételei hordozzák az azonosítót');
const pickK = (kind, k) => { const x = feedItems.filter(i => i.kind === kind)[k]; return { kind: x.kind, ref: x.ref }; };
assert.match(P('dvRun', H1, { tpl_id: tpl.tpl_id, items: [] }).error, /legalább egy tételt/);
assert.match(P('dvRun', H1, { tpl_id: tpl.tpl_id, items: [pickK('hir', 0), pickK('hir', 1), pickK('hir', 2), pickK('tud', 0), pickK('tud', 1), pickK('tud', 2), pickK('tud', 3)] }).error, /legfeljebb 6/);
assert.match(P('dvRun', H1, { tpl_id: tpl.tpl_id, items: [{ kind: 'hir', ref: 'NINCS' }] }).error, /nem található/);
assert.match(P('dvRun', H2, { tpl_id: tpl.tpl_id, items: [pickK('hir', 0)] }).error, /A sablon nem található/);
const unratedFeed = env.table('feed').filter(r => r.ai_rel === '' && r.owner === 'hal1')[0];
assert.match(P('dvRun', H1, { tpl_id: tpl.tpl_id, items: [{ kind: 'hir', ref: unratedFeed.feed_id }] }).error, /nincs AI-val értékelve|nem található/);
const pvd = ok(P('dvPreview', H1, { tpl_id: tpl.tpl_id, items: [pickK('hir', 0), pickK('tud', 0)], focus: 'FOKUSZ-X' }));
assert.equal(pvd.key, 'dv_run'); assert.equal(pvd.parts.length, 7); assert.match(pvd.user, /FOKUSZ-X/); assert.match(pvd.system, /nincs engedélyezve/);
const itemsD = [pickK('hir', 0), pickK('tud', 0), pickK('tud', 1)];
const art0 = articleFetches, calls0 = serverClaude;
const dv = run('dvRun', H1, { tpl_id: tpl.tpl_id, items: itemsD, focus: 'FOKUSZ-Y', use_web: false });
assert.equal(serverClaude, calls0, 'a mélyfúrás a hallgató kulcsával, a böngészőből fut');
assert.ok(articleFetches > art0, 'a hír szövegét a szerver letölti, AI nélkül');
assert.equal(dv.content.tetelek.length, 2, 'dupla és nem létező sorszámú tétel elvetve');
assert.equal(dv.content.kapcsolodo_forrasok.length, 0, 'webeszköz nélkül nincs kapcsolódó forrás');
assert.equal(dv.content.kutatasi_valtozok.length, 2, 'a duplikált változó elvetve'); assert.equal(dv.content.kutatasi_valtozok[1].szerep, 'egyeb'); assert.deepEqual(dv.content.kutatasi_valtozok[0].forras, [1]);
assert.match(claudeLog[claudeLog.length - 1].u, /Szöveg: Ez a\(z\) 0\. bekezdés/, 'a letöltött cikkszöveg a modellnek is átment');
assert.match(claudeLog[claudeLog.length - 1].u, /FOKUSZ-Y/); assert.equal(claudeLog[claudeLog.length - 1].max, 9000);
assert.equal(dv.sources.length, 3);
const dvW = run('dvRun', H1, { tpl_id: tpl.tpl_id, items: itemsD, use_web: true });
assert.deepEqual(dvW.content.kapcsolodo_forrasok.map(x => x.cim), ['Talált'], 'csak a keresésben szereplő, nem saját oldal marad'); assert.equal(dvW.content._elvetett_web, 2);
assert.match(claudeLog[claudeLog.length - 1].sys, /legfeljebb 6 keresés/); assert.equal(claudeLog[claudeLog.length - 1].max, 12000);
const dvl = ok(P('dvList', H1, {})); assert.equal(dvl.items.length, 2); assert.equal(dvl.items[0].cim, 'Mélyfúrás teszt');
assert.equal(ok(P('dvGet', A, { dv_id: dv.dv.dv_id })).content.cim, 'Mélyfúrás teszt'); assert.match(P('dvGet', H2, { dv_id: dv.dv.dv_id }).error, /nem található/); assert.equal(ok(P('dvList', H2, {})).items.length, 0);
// az elemzés felhasználja a mélyfúrásokat
const stD = ok(P('anStats', H1, { tpl_id: tpl.tpl_id })); assert.equal(stD.dives, 2); assert.equal(stD.use_dives, true);
const anD = run('anRun', H1, { tpl_id: tpl.tpl_id });
assert.match(claudeLog[claudeLog.length - 1].u, /Mélyfúrás M1: Mélyfúrás teszt/); assert.match(claudeLog[claudeLog.length - 1].u, /Kutatási változók: Promóció \(magyarazo\)/);
assert.equal(anD.report.melyfuras.length, 2); assert.equal(anD.report.melyfuras[0].valtozok.length, 2); assert.ok(anD.report.melyfuras[0].tetelek.some(t => t.n > 0), 'a mélyfúrás tételei az elemzés sorszámaira képeződnek');
assert.equal(anD.an.params.dive_count, 2);
const anN = run('anRun', H1, { tpl_id: tpl.tpl_id, use_dives: false });
assert.equal(anN.report.melyfuras.length, 0); assert.match(claudeLog[claudeLog.length - 1].u, /nincs mélyfúrás, vagy a mélyfúrások felhasználása ki van kapcsolva/);
// a terv az elemzésen keresztül megkapja a változókat és a nyitott kérdéseket
run('plBase', H1, { tpl_id: tpl.tpl_id, an_id: anD.an.an_id, constraints: '' });
assert.match(claudeLog[claudeLog.length - 1].u, /Mélyfúrás M1: Mélyfúrás teszt/); assert.match(claudeLog[claudeLog.length - 1].u, /Kutatási változók: Promóció \(magyarazo, mérés: heti adat\)/);
assert.match(claudeLog[claudeLog.length - 1].u, /Nyitott kérdések: Mi van, ha\?/);

// --- gyűjtési körök szerinti szűrés
const runsAt = D(0) + ' 09:00:00';
env.appendRow_(ss, 'feedruns', { run_id: 'RUNX', tpl_id: tpl.tpl_id, owner: 'hal1', started_at: runsAt, trigger: 'kezi', days: 7, topics: 2, added: 2 });
env.appendRow_(ss, 'feedruns', { run_id: 'RUNNULL', tpl_id: tpl.tpl_id, owner: 'hal1', started_at: runsAt, trigger: 'kezi', days: 7, topics: 1, added: 0 });
env.appendRow_(ss, 'feedruns', { run_id: 'RUNH2', tpl_id: tpl.tpl_id, owner: 'hal2', started_at: runsAt, trigger: 'kezi', days: 7, topics: 1, added: 5 });
env.appendRow_(ss, 'sciruns', { run_id: 'RUNS', tpl_id: tpl.tpl_id, owner: 'hal1', started_at: D(1) + ' 10:00:00', topic_id: T[0].id, topic_name: T[0].nev, added: 4 });
feed(T[0], { run_id: 'RUNX', ai_rel: 5 }); feed(T[1], { run_id: 'RUNX', ai_rel: 4 });
sci(T[0], { run_id: 'RUNS', ai_rel: 4 }); sci(T[0], { run_id: 'RUNS', ai_rel: 5 });
const mR = ok(P('anMeta', H1, {}));
assert.deepEqual(mR.runs.map(r => r.run_id), ['RUNX', 'RUNS'], 'a körök legfrissebb elöl; a 0 új tételes és a másik hallgató köre nem szerepel');
assert.equal(mR.runs[0].kind, 'hir'); assert.equal(mR.runs[1].kind, 'tud');
const allUsed = ok(P('anStats', H1, { tpl_id: tpl.tpl_id })).used;
const onlyX = ok(P('anStats', H1, { tpl_id: tpl.tpl_id, run_ids: ['RUNX'] }));
assert.equal(onlyX.used, 2, 'csak a kijelölt kör tételei'); assert.ok(allUsed > onlyX.used);
assert.equal(ok(P('anStats', H1, { tpl_id: tpl.tpl_id, run_ids: ['NINCS'] })).used, 0, 'ismeretlen kör: nincs tétel');
assert.equal(ok(P('anStats', H1, { tpl_id: tpl.tpl_id, run_ids: ['RUNX', 'RUNX', 7] })).used, 2);
const anR = run('anRun', H1, { tpl_id: tpl.tpl_id, run_ids: ['RUNX', 'RUNS'] , min_rel: 1 });
assert.equal(anR.sources.length, 4); assert.deepEqual(anR.an.params.run_ids, ['RUNX', 'RUNS']);

// --- promptok az admin számára
const pr = ok(P('prompts', A, {})) ; const keys = pr.prompts.map(p => p.key);
['an_report', 'dv_run', 'pl_base', 'pl_option', 'pl_compare'].forEach(k => assert.ok(keys.indexOf(k) >= 0, k));
assert.equal(pr.prompts.find(p => p.key === 'an_report').parts.length, 7);
console.log('Elemzés és Kutatási terv: minden teszt rendben (' + claudeLog.length + ' modellhívás a végén, szerver: ' + serverClaude + ')');
