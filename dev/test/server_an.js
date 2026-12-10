// Tesztszerver az Elemzés, Kutatási terv és Mélyfúrás felület böngészős teszthez (e2e_elemzes.py). Seedelt hal1 sablon, témakörterv, értékelt hírek és cikkek.
const http = require('http');
const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || require('path').resolve(__dirname, '../src');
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
// egy külön gyűjtési kör (RUN1) két értékelt hírrel
env.appendRow_(ss, 'feedruns', { run_id: 'RUN1', tpl_id: tpl.tpl_id, owner: 'hal1', started_at: D(0) + ' 08:30:00', trigger: 'kezi', days: 7, topics: 1, added: 2 });
feed(T[0], { run_id: 'RUN1', ai_rel: 5 }); feed(T[0], { run_id: 'RUN1', ai_rel: 4 });

let browserClaude = 0, keysSeen = [], lastDelay = 0;
http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api') { const j = JSON.parse(body || '{}'); return res.end(JSON.stringify(P(j.action, j.token, j.args))); }
    if (req.url === '/claude') { browserClaude++; keysSeen.push(req.headers['x-api-key']); return res.end(JSON.stringify(claudeBody(JSON.parse(body)))); }
    if (req.url === '/stats') return res.end(JSON.stringify({ serverClaude, browserClaude, keysSeen, tplId: tpl.tpl_id, log: claudeLog.map(x => ({ u: x.u.slice(0, 4000), model: x.model, max: x.max })) }));
    res.statusCode = 404; res.end('{}');
  });
}).listen(8788, () => console.log('ready'));
