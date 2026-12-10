// Tudományos források (Sci.gs) háttérteszt: szimulált Apps Script, hamis OpenAlex- és Anthropic-végponttal.
const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = ['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Feed.gs', 'Sci.gs'].map(f => SRC + '/' + f);

const inv = text => { const o = {}; text.split(' ').forEach((w, i) => { (o[w] = o[w] || []).push(i); }); return o; };
const work = (n, title, o) => Object.assign({
  id: 'https://openalex.org/W' + n, doi: 'https://doi.org/10.1000/x' + n, display_name: title, publication_year: 2024, publication_date: '2024-05-0' + (n % 9 + 1),
  type: 'article', cited_by_count: n * 3, language: 'en', open_access: { is_oa: n % 2 === 0, oa_url: n % 2 === 0 ? 'https://oa.example/' + n : null },
  best_oa_location: null, primary_location: { source: { display_name: 'Journal ' + n }, landing_page_url: 'https://j.example/' + n },
  authorships: [1, 2, 3, 4, 5, 6, 7].map(i => ({ author: { display_name: 'Szerző ' + n + '/' + i } })),
  abstract_inverted_index: inv('We study ' + title + ' using weekly data from retail chains in Hungary. Promotions improve accuracy by 8 percent.')
}, o || {});
let oaLog = [], oaServer = 0;
function oaFor(url) {
  const u = new URL(url), q = u.searchParams.get('search'), per = Number(u.searchParams.get('per_page'));
  oaLog.push({ q, filter: u.searchParams.get('filter'), per, sort: u.searchParams.get('sort'), key: u.searchParams.get('api_key'), sel: u.searchParams.get('select'), raw: url });
  if (q === 'bad term') return { status: 429, text: 'Too many requests' };
  if (q === 'empty term') return { status: 200, text: JSON.stringify({ results: [] }) };
  let res = [];
  if (q === 'demand forecasting retail') res = [work(1, 'Demand forecasting in grocery retail'), work(2, 'Machine learning for sales forecasts'), work(3, 'Paper without abstract', { abstract_inverted_index: null }),
    work(4, 'Hungarian retail chains and AI')];
  else if (q === 'machine learning sales') res = [work(5, 'Gradient boosting for promotions'), work(6, 'Duplicate DOI of the second paper', { doi: 'https://doi.org/10.1000/X2' }), work(2, 'Machine learning for sales forecasts'), work(7, 'LSTM sales study')];
  else if (q === 'third term') res = [work(8, 'Third term paper'), work(9, 'Another third')];
  else if (q === 'many') res = Array.from({ length: 100 }, (_, i) => work(100 + i, 'Sok találat ' + i));
  return { status: 200, text: JSON.stringify({ results: res.slice(0, per) }) };
}

function claudeBody(p) {
  const sys = String(p.system || ''), u = String((p.messages[0] || {}).content || '');
  let obj;
  if (/Kutatásmódszertani tanácsadó vagy\. Gyakorló vezetőket/.test(sys)) {
    obj = { temakorok: [
      { nev: 'Keresletelőrejelzés', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['keresletelőrejelzés'], kereses_en: ['demand forecasting'], openalex: ['demand forecasting retail', 'machine learning sales', 'third term'], kizarasok: ['energia'] },
      { nev: 'Üres téma', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['üres'], kereses_en: ['empty'], openalex: ['empty term'], kizarasok: [] },
      { nev: 'Kifejezés nélkül', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['semmi'], kereses_en: ['nothing'], openalex: [], kizarasok: [] }], megjegyzes: '' };
  } else if (/Kutatási szakirodalom-szűrő vagy/.test(sys)) {
    rankLog.push({ sys, u, model: p.model });
    const ids = [...u.matchAll(/^\[(S\d+)\] Cím:/gm)].map(m => m[1]);
    obj = { ertekelesek: ids.map((id, i) => {
      const noAbs = new RegExp('\\[' + id + '\\] Cím:[^\\n]*\\n[^\\n]*\\nAbsztrakt: NINCS ABSZTRAKT').test(u);
      return { id: i % 3 === 2 ? '[' + id + ']' : id, cim_hu: i % 2 ? '' : 'Magyar cím ' + i, relevancia: noAbs ? 5 : (i % 5) + 1, indok: noAbs ? 'absztrakt nélkül' : 'az absztrakt alapján',
        osszefoglalo: 'Összefoglaló ' + i, miert_fontos: 'Fontos ' + i, kutatasi_cel: 'Cél ' + i, kutatasi_kerdesek: i % 2 ? [] : ['K1 ' + i, 'K2', 'K3', 'K4', 'K5'], minta: i % 2 ? 'Heti adatok' : '',
        foldrajzi_scope: 'Magyarország', adat_modszertan: 'Gradiens boosting', fobb_megallapitasok: '8 százalékos javulás', nem_derul_ki: ['hamis'] };
    }).concat([{ id: 'NEMLÉTEZŐ', relevancia: 5, indok: 'x' }]), megjegyzes: 'ok' };
  } else throw new Error('ismeretlen prompt: ' + sys.slice(0, 80));
  return { content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 500 } };
}
let rankLog = [], serverClaude = 0;
const env = makeEnv(files, (kind, url, opt) => {
  if (kind === 'openalex') { oaServer++; const r = oaFor(url); return { getResponseCode: () => r.status, getContentText: () => r.text }; }
  serverClaude++;
  const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
let needs = [];
/** A böngésző szerepe: a {__need} lépéseket kiszolgálja (OpenAlex és Claude), és újraindítja a műveletet. */
function run(action, token, args) {
  const r = [];
  for (let k = 0; k < 12; k++) {
    const d = ok(P(action, token, Object.assign({}, args, { _r: r })));
    if (!d || !d.__need) return d;
    needs.push(d.__need);
    if (d.__need.kind === 'openalex') r.push({ kind: 'openalex', items: d.__need.urls.map(oaFor) });
    else r.push({ kind: 'claude', status: 200, ms: 800, body: claudeBody(d.__need.payload) });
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
let m = ok(P('sciMeta', H1, {})); assert.equal(m.tpl, null);
assert.equal(m.perMin, 20); assert.equal(m.perMax, 50); assert.equal(m.perDefault, 25); assert.equal(m.yearsMax, 5); assert.equal(m.defaultModel, 'claude-haiku-5-5');
assert.deepEqual(m.typesDefault, ['article', 'review']); assert.equal(m.serverKey, false);
assert.match(P('sciSearch', H1, {}).error, /Nincs aktív sablon/);
assert.equal(ok(P('sciList', H1, {})).total, 0);

const F = { nev: 'Dok', terulet: 'kiskereskedelem', szerep: 'kutató', tema: 'AI keresletelőrejelzés', kulcsfogalmak: 'gépi tanulás; keresletelőrejelzés; demand forecasting', nem_erdekli: 'e-sport', foldrajz: 'EU', nyelvek: ['hu', 'en'], forrasszam: 10 };
const tpl = ok(P('tplSave', H1, { fields: F })).items[0];
assert.match(P('sciSearch', H1, { topic_id: 'x' }).error, /nincs témakörterv/);
const T = run('tplPlan', H1, { tpl_id: tpl.tpl_id }).tpl.plan.temakorok;

m = ok(P('sciMeta', H1, {}));
assert.equal(m.tpl.topics.length, 3); assert.deepEqual(m.tpl.topics[0].openalex, ['demand forecasting retail', 'machine learning sales', 'third term']);
assert.deepEqual(m.tpl.topics[2].openalex, []);

// --- keresés hallgatóként: a böngésző kérdez, a szerver nem hív OpenAlexet
oaLog = []; oaServer = 0; needs = [];
let r1 = ok(P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id }));
assert.ok(r1.__need && r1.__need.kind === 'openalex', 'első lépés: a böngésző kérdez');
assert.equal(r1.__need.urls.length, 3); assert.equal(oaServer, 0);
assert.ok(r1.__need.urls.every(u => !/api_key/.test(u)), 'a szerver nem tesz kulcsot a hallgatói kérésre');
let d = run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id });
assert.equal(oaServer, 0, 'hallgatói munkamenetben a szerver nem hív OpenAlexet');
assert.equal(oaLog.length >= 3, true);
const q0 = oaLog.find(x => x.q === 'demand forecasting retail');
assert.equal(q0.per, 35, 'ceil(25*1.4)'); assert.equal(q0.sort, 'relevance_score:desc');
assert.match(q0.filter, /^from_publication_date:\d{4}-\d{2}-\d{2},to_publication_date:\d{4}-\d{2}-\d{2},type:article\|review$/);
const yr = Number(q0.filter.match(/from_publication_date:(\d{4})/)[1]), nowY = new Date().getFullYear();
assert.ok(nowY - yr >= 4 && nowY - yr <= 5, 'alapból az utolsó 5 év: ' + q0.filter);
assert.match(q0.sel, /abstract_inverted_index/);
// a nyers URL-ben a | és : kódolva van (Apps Script elvárás)
assert.ok(!/[|:]/.test(q0.raw.split('filter=')[1].split('&')[0]), 'kódolt szűrő');
assert.deepEqual(d.terms, ['demand forecasting retail', 'machine learning sales', 'third term']);
// összefésülés: kifejezésenként váltogatva, ismétlés (azonos DOI vagy azonosító) nélkül
// 1: W1,W2,W3,W4 | 2: W5,W6(DOI=W2),W2,W7 | 3: W8,W9  -> W1,W5,W8,W2,W9,W3,W4,W7 (W6 kiesik: azonos DOI, a második W2 is)
const ids = d.items.map(x => Number(x.oa_id.slice(1)));
assert.deepEqual(ids, [1, 5, 8, 2, 9, 3, 4, 7], 'váltogató összefésülés, duplikátum nélkül: ' + ids);
assert.equal(d.added, 8); assert.equal(d.fetched, 4 + 4 + 2); assert.equal(d.errors.length, 0);
assert.equal(d.items[0].rank, 1); assert.equal(d.items[7].rank, 8);
const w2 = d.items.find(x => x.oa_id === 'W2'); assert.deepEqual(w2.terms.slice().sort(), ['demand forecasting retail', 'machine learning sales']);
assert.equal(w2.authors, 'Szerző 2/1; Szerző 2/2; Szerző 2/3; Szerző 2/4; Szerző 2/5; Szerző 2/6 et al.');
assert.equal(w2.doi, '10.1000/x2'); assert.equal(w2.link, 'https://doi.org/10.1000/x2'); assert.equal(w2.venue, 'Journal 2'); assert.equal(w2.is_oa, true); assert.equal(w2.oa_url, 'https://oa.example/2');
const w3 = d.items.find(x => x.oa_id === 'W3'); assert.equal(w3.has_abstract, false); assert.equal(w3.abstract, '');
assert.match(d.items[0].abstract, /^We study Demand forecasting in grocery retail using weekly data/);
let L = ok(P('sciList', H1, {})); assert.equal(L.total, 8); assert.equal(L.runs.length, 1);
assert.equal(L.runs[0].added, 8); assert.deepEqual(L.runs[0].terms, d.terms); assert.equal(L.runs[0].filters.years, 5);

// --- ismétlés: minden már ismert
d = run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id });
assert.equal(d.added, 0); assert.equal(d.dup, 8); assert.equal(ok(P('sciList', H1, {})).total, 8);

// --- szűrők és korlátok
oaLog = [];
d = run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], years: 2, types: ['article', 'preprint', 'nincs-ilyen', 'article'], oa: true, min_cited: 10, lang: 'HU', has_abstract: true, per_topic: 5 });
let f = oaLog[0].filter;
assert.match(f, /type:article\|preprint(,|$)/); assert.ok(/is_oa:true/.test(f) && /cited_by_count:>9/.test(f) && /language:hu/.test(f) && /has_abstract:true/.test(f), f);
assert.equal(oaLog[0].per, 28, 'a darabszám legalább 20: ceil(20*1.4)');
assert.ok(nowY - Number(f.match(/from_publication_date:(\d{4})/)[1]) >= 1 && nowY - Number(f.match(/from_publication_date:(\d{4})/)[1]) <= 2, 'két év: ' + f);
oaLog = [];
run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], years: 99, per_topic: 500, lang: 'magyar', types: [] });
assert.equal(oaLog[0].per, 70, 'legfeljebb 50 darab: ceil(50*1.4)'); assert.ok(!/type:/.test(oaLog[0].filter), 'típus nélkül nincs típusszűrő'); assert.ok(!/language:/.test(oaLog[0].filter));
assert.ok(nowY - Number(oaLog[0].filter.match(/from_publication_date:(\d{4})/)[1]) <= 5, 'legfeljebb 5 év');
oaLog = [];
run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['many'], per_topic: 50 });
assert.equal(oaLog[0].per, 70);
assert.equal(ok(P('sciList', H1, {})).items.filter(x => /^Sok találat/.test(x.title)).length, 50, '50 darab menti');
oaLog = [];
run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['many'], per_topic: 20 });
assert.equal(ok(P('sciList', H1, {})).items.filter(x => /^Sok találat/.test(x.title)).length, 50, 'ismert cikk nem kerül be újra');

// --- kifejezések: üres lista hibát ad, nincs megadva: a témakör kifejezései, szóközök és ismétlés tisztítva
assert.match(P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['  ', 'ab'] }).error, /legalább egy keresőkifejezést/);
assert.match(P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[2].id }).error, /legalább egy keresőkifejezést/);
d = run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[1].id });
assert.equal(d.added, 0); assert.equal(d.fetched, 0); assert.equal(d.errors.length, 0);
oaLog = [];
run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['  third   term ', 'third term', 'a', 'x1 x2', 'q3 q3', 'q4 q4', 'q5 q5', 'q6 q6', 'q7 q7'] });
assert.equal(oaLog.length, 6, 'legfeljebb 6 kifejezés, ismétlés nélkül'); assert.equal(oaLog[0].q, 'third term');

// --- hibák: egy kifejezés hibája nem állítja meg a keresést; ha mind hibás, érthető hiba
d = run('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['bad term', 'third term'], per_topic: 20 });
assert.equal(d.errors.length, 1); assert.match(d.errors[0], /bad term: .*429/); assert.equal(d.detail[0].n, 0); assert.equal(d.detail[1].n, 2);
let e = P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['bad term'], _r: [{ kind: 'openalex', items: [{ status: 429, text: '' }] }] });
assert.equal(e.ok, false); assert.match(e.error, /nem adott választ/); assert.match(e.error, /Kulcsaim/);
e = P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], _r: [{ kind: 'openalex', items: [{ status: 0, text: '' }] }] });
assert.match(e.error, /a böngésző nem érte el az OpenAlexet/);
e = P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], _r: [{ kind: 'claude', status: 200 }] });
assert.match(e.error, /sorrendje nem egyezik/);
e = P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], _r: [{ kind: 'openalex', items: [] }] });
assert.match(e.error, /sorrendje nem egyezik/);
// a hibás keresés nem írt az adatbázisba
const runsBefore = ok(P('sciList', H1, {})).runs.length;
P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['bad term'], _r: [{ kind: 'openalex', items: [{ status: 429, text: '' }] }] });
assert.equal(ok(P('sciList', H1, {})).runs.length, runsBefore);

// --- elvetés, láthatóság
L = ok(P('sciList', H1, {}));
const one = L.items[0];
ok(P('sciSet', H1, { sci_id: one.sci_id, status: 'elvetett' }));
assert.equal(ok(P('sciList', H1, {})).items.find(x => x.sci_id === one.sci_id).status, 'elvetett');
assert.match(P('sciSet', H2, { sci_id: one.sci_id, status: 'aktiv' }).error, /nem található/);
ok(P('sciSet', H1, { sci_id: one.sci_id, status: 'aktiv' }));
assert.equal(ok(P('sciList', H2, {})).items.length, 0);
assert.equal(ok(P('sciList', A, { view: 'u:hal1' })).readonly, true);
assert.equal(ok(P('sciList', A, { view: 'u:hal1' })).items.length, L.total);

// --- AI-válogatás: előnézet
const pv = ok(P('sciPreview', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, limit: 20 }));
assert.equal(pv.candidates, 8, 'legfeljebb 8 cikk egy hívásban'); assert.ok(pv.waiting > 8); assert.equal(pv.batch, 8);
assert.equal(pv.parts.map(p => p.id).join(','), 'szerep,kontextus,feladat,szabalyok,mezok,kizarasok,kimenet');
assert.match(pv.user, /\[S\d+\] Cím: .*\nSzerzők: .* \| Folyóirat: .* \| Év: 2024 \| Típus: article \| Hivatkozások: \d+ \| Szabad hozzáférés: (igen|nem)\nAbsztrakt: /);
assert.ok(!/\{\{/.test(pv.system + pv.user));
assert.match(pv.system, /kutatasi_kerdesek/); assert.match(pv.system, /nem_derul_ki/); assert.match(pv.system, /Ne találj ki/);
assert.ok(!/—/.test(pv.system + pv.user), 'nincs gondolatjel');

// --- AI-válogatás: a hallgató saját kulcsával (delegált hívás), a szervernek nincs Claude-hívása
const sc0 = serverClaude, sa0 = ok(P('sciList', A, { view: 'u:hal1' })).items.filter(x => x.ai_rel).length;
assert.equal(sa0, 0);
let rk = run('sciRank', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, limit: 99, model: 'claude-haiku-5-5' });
assert.equal(serverClaude, sc0, 'a szerver nem hívott Claude-ot'); assert.ok(needs.some(n => n.kind === 'claude' && n.payload.model === 'claude-haiku-5-5'));
assert.equal(rk.requested, 8); assert.equal(rk.ranked, 8); assert.ok(rk.remaining > 0);
assert.equal(rankLog[rankLog.length - 1].model, 'claude-haiku-5-5');
const ai0 = rk.items.find(x => x.title === 'Paper without abstract');
const withAbs = rk.items.filter(x => x.has_abstract);
assert.ok(withAbs.length >= 6 && withAbs.every(x => x.ai_rel >= 1 && x.ai_rel <= 5 && x.ai.osszefoglalo));
if (ai0) {
  assert.equal(ai0.ai.absztrakt_nelkul, true); assert.ok(ai0.ai_rel <= 3, 'absztrakt nélkül legfeljebb 3');
  assert.equal(ai0.ai.kutatasi_cel, ''); assert.equal(ai0.ai.osszefoglalo, ''); assert.deepEqual(ai0.ai.kutatasi_kerdesek, []); assert.equal(ai0.ai.nem_derul_ki.length, 6);
}
const q1 = withAbs.find(x => x.ai.kutatasi_kerdesek.length);
assert.equal(q1.ai.kutatasi_kerdesek.length, 4, 'legfeljebb 4 kérdés'); assert.ok(!q1.ai.nem_derul_ki.includes('kutatasi_kerdesek'));
const q2 = withAbs.find(x => !x.ai.kutatasi_kerdesek.length); assert.ok(q2.ai.nem_derul_ki.includes('kutatasi_kerdesek')); assert.ok(!q2.ai.nem_derul_ki.includes('hamis'));
const q3 = withAbs.find(x => !x.ai.minta); assert.ok(q3.ai.nem_derul_ki.includes('minta'));
// az értékelések eltárolódtak
L = ok(P('sciList', H1, {})); assert.equal(L.items.filter(x => x.ai_rel).length, 8); assert.ok(L.items.find(x => x.ai_rel).ai.fobb_megallapitasok);
// a következő kör a maradékot viszi, az értékelt nem kerül újra be
const seen = new Set(rk.items.map(x => x.sci_id));
rk = run('sciRank', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, limit: 8, model: 'claude-sonnet-5-5' });
assert.ok(rk.items.every(x => !seen.has(x.sci_id)) && rk.ranked === 8);
assert.equal(ok(P('sciRank', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, model: 'claude-opus-5-5' })).__need.payload.model, 'claude-opus-5-5', 'a hallgató a saját kulcsán Opust is választhat');
assert.match(P('sciRank', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, model: 'nincs-ilyen' }).error, /Ismeretlen modell/);
// újraértékelés kiválasztott cikkre (ids)
const again = run('sciRank', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, ids: [one.sci_id], model: 'claude-haiku-5-5' });
assert.equal(again.ranked, 1); assert.equal(again.remaining, 0);
// más hallgató cikkét nem lehet értékelni
assert.match(P('sciRank', H2, { tpl_id: tpl.tpl_id, topic_id: T[0].id, ids: [one.sci_id] }).error, /nem található/);

// --- admin: a szerver kérdez, a szerverkulccsal
ok(P('setOaKey', A, { key: 'oa-admin-key-123' }));
const tplA = ok(P('tplSave', A, { fields: F })).items[0];
const TA = ok(P('tplPlan', A, { tpl_id: tplA.tpl_id })).tpl.plan.temakorok;
assert.equal(ok(P('sciMeta', A, {})).serverKey, true);
oaLog = []; oaServer = 0;
d = ok(P('sciSearch', A, { tpl_id: tplA.tpl_id, topic_id: TA[0].id, terms: ['third term'] }));
assert.equal(oaServer, 1); assert.equal(oaLog[0].key, 'oa-admin-key-123'); assert.equal(d.added, 2);
assert.equal(ok(P('sciList', H1, {})).items.every(x => x.sci_id), true);
assert.equal(ok(P('sciList', A, {})).total, 2);
// az admin nem láthatja saját keresésként a hallgató cikkeit, de nézetben igen
assert.equal(ok(P('sciList', A, { view: 'u:hal1' })).total > 8, true);
// a kulcs nem szivárog a hibaüzenetbe
const keyErr = P('sciSearch', A, { tpl_id: tplA.tpl_id, topic_id: TA[0].id, terms: ['bad term'] });
assert.ok(!/oa-admin-key-123/.test(JSON.stringify(keyErr)), 'nincs kulcs a hibában'); assert.match(keyErr.error, /nem adott választ/);

// --- szerverkulcs mellett a hallgató keresését is a szerver futtatja, a kulcs nem jut el a böngészőhöz
assert.equal(ok(P('sciMeta', H1, {})).serverKey, true);
oaLog = []; oaServer = 0;
const sv = ok(P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['third term'], per_topic: 20, years: 4 }));
assert.ok(!sv.__need, 'nincs böngészős lépés'); assert.ok(oaServer >= 1 && oaLog[0].key === 'oa-admin-key-123');
assert.ok(!/oa-admin-key-123/.test(JSON.stringify(sv)), 'a kulcs nem szivárog a válaszba');
const svErr = P('sciSearch', H1, { tpl_id: tpl.tpl_id, topic_id: T[0].id, terms: ['bad term'] });
assert.ok(!/oa-admin-key-123/.test(JSON.stringify(svErr))); assert.match(svErr.error, /Admin fül/);
// --- a hallgató saját OpenAlex-kulcsa: a böngésző teszi az URL-hez (nem a szerver)
assert.ok(needs.filter(n => n.kind === 'openalex').every(n => n.urls.every(u => !/api_key/.test(u))));

// --- prompt a Promptok fülön
assert.ok(ok(P('prompts', A)).prompts.some(p => p.key === 'sci_rank'));
// --- frissítés: ha a lapok hiányoznak, a verzióemelés újra létrehozza őket
delete env.sheets.sci; delete env.sheets.sciruns; env.props.SCHEMA_VER = '2.0-dev-5';
assert.equal(ok(P('sciList', H1, {})).total, 0);
assert.ok(env.sheets.sci && env.sheets.sciruns); assert.equal(env.props.SCHEMA_VER, '2.0-dev-6');
assert.deepEqual(env.sheets.sci.data[0], env.SCHEMA.sci);
console.log('sci tests OK; OpenAlex-kérések:', oaLog.length, 'szerver Claude-hívások:', serverClaude);
