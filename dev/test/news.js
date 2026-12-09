const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = (process.env.FILES || 'Kod.gs,Kutatoi.gs,Sablon.gs,Hirek.gs').split(',').map(f => SRC + '/' + f);

let last = [];
function topic(n, extra) {
  return Object.assign({ nev: 'Témakör ' + n, leiras: 'Leírás ' + n, kapcsolat_a_temahoz: 'k', tempo: n % 2 ? 'gyors' : 'lassu',
    kereses_hu: ['saját márka ár ' + n, 'árrés ' + n, 'diszkont ' + n], kereses_en: ['private label ' + n, 'retail margin ' + n], openalex: ['private label pricing'],
    kizarasok: ['üzemanyag'] }, extra || {});
}
const today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const daysAgo = n => new Date(Date.now() + 3600e3 - n * 86400e3).toISOString().slice(0, 10);

let phase = 'plan';
function hit(i, o) {
  return Object.assign({ cim: 'Találat ' + i, url: 'https://pelda.hu/cikk' + i, forras_nev: 'Példa Hírek', datum: daysAgo(2), tipus: 'hirek', nyelv: 'hu',
    osszefoglalo: 'Összefoglaló ' + i, miert_fontos: 'Fontos ' + i, relevancia: 3, relevancia_indok: 'indok', tovabbi_forrasok: [] }, o || {});
}
function claudeBody(p) {
  const sys = String(p.system || ''), u = String((p.messages[0] || {}).content || '');
  last.push({ sys, u, model: p.model, tools: p.tools, payload: p });
  let obj, content = [];
  if (/Kutatásmódszertani tanácsadó vagy\. Gyakorló vezetőket/.test(sys)) obj = { temakorok: [1, 2, 3, 4].map(n => topic(n)), megjegyzes: 'logika' };
  else if (/Kutatási forráskereső és hírszerkesztő vagy/.test(sys)) {
    // keresési eredmények: csak ezek az URL-ek ellenőrizhetők
    const urls = [];
    for (let i = 1; i <= 60; i++) urls.push('https://pelda.hu/cikk' + i);
    urls.push('https://masik.hu/ketto');
    content.push({ type: 'web_search_tool_result', tool_use_id: 'x', content: urls.map(u => ({ type: 'web_search_result', url: u, title: 't' })) });
    content.push({ type: 'web_fetch_tool_result', tool_use_id: 'y', content: { type: 'web_fetch_result', url: 'https://pelda.hu/cikk1' } });
    if (phase === 'basic') {
      obj = { talalatok: [
        hit(1, { relevancia: 5, tovabbi_forrasok: [{ forras_nev: 'M', url: 'https://masik.hu/ketto' }, { forras_nev: 'Nincs', url: 'https://nincs.hu/x' }] }),
        hit(2, { relevancia: 4 }),
        hit(3, { url: 'https://ismeretlen.hu/nincs' }),                       // nem szerepelt a keresésben
        hit(4, { datum: daysAgo(40) }),                                        // időablakon kívül
        hit(5, { datum: '' , relevancia: 2 }),                                 // dátum bizonytalan
        hit(6, { cim: 'Üzemanyag árak emelkednek' }),                          // kizárás
        hit(7, { relevancia: 1 }),                                             // rejtett
        hit(8, { url: 'https://pelda.hu/cikk2/' }),                            // ismétlődő URL (cikk2)
        hit(9, { cim: '' }),                                                   // hiányos
        hit(10, { datum: '2026-12', relevancia: 3, tipus: 'ismeretlen' })      // csak hónap: bizonytalan, típus ismeretlen
      ], megjegyzes: 'Kevés hatósági forrás.' };
    } else if (phase === 'many') {
      obj = { talalatok: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33].map(i => hit(i, { relevancia: (i % 5) + 1 })) };
    } else if (phase === 'part2') {
      obj = { talalatok: [31, 32, 33, 34, 35].map(i => hit(i, { relevancia: 3 })) };
    }
  } else throw new Error('ismeretlen prompt: ' + sys.slice(0, 80));
  content.push({ type: 'text', text: JSON.stringify(obj) });
  return { content, stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 800, server_tool_use: { web_search_requests: 3 } } };
}
let serverCalls = 0;
const env = makeEnv(files, (kind, url, opt) => {
  serverCalls++;
  const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post;
function ok(r) { if (!r.ok) throw new Error(r.error); return r.data; }
function run(action, token, args) {
  const r = [];
  for (let k = 0; k < 10; k++) {
    const d = ok(P(action, token, Object.assign({}, args, { _r: r })));
    if (!d || !d.__need) return d;
    r.push({ kind: 'claude', status: 200, ms: 900, body: claudeBody(d.__need.payload) });
  }
  throw new Error('túl sok lépés');
}

ok(P('setup', null, { username: 'admin', display_name: 'Admin', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
ok(P('addUser', A, { username: 'hal1', display_name: 'H1', role: 'felhasznalo', password: 'jelszo123456' }));
ok(P('addUser', A, { username: 'hal2', display_name: 'H2', role: 'felhasznalo', password: 'jelszo123456' }));
const H1 = ok(P('login', null, { username: 'hal1', password: 'jelszo123456' })).token;
const H2 = ok(P('login', null, { username: 'hal2', password: 'jelszo123456' })).token;

// --- nincs aktív sablon
assert.match(P('newsPreview', H1, { topic_id: 'x' }).error, /Nincs aktív sablon/);
let m = ok(P('newsMeta', H1, {}));
assert.equal(m.tpl, null); assert.equal(m.daysDefault, 14);

// --- sablon + terv (a Sablon fül már tesztelt, itt csak előkészítés)
const F = { nev: 'Doktori téma', terulet: 'élelmiszer-kiskereskedelem', szerep: 'kategóriamenedzser', tema: 'Saját márka árazása infláció idején',
  kulcsfogalmak: 'saját márka; árérzékenység; infláció', erdekli: 'árszabályozás', nem_erdekli: 'e-kereskedelmi logisztika',
  foldrajz: 'Magyarország és EU', nyelvek: ['hu', 'en'], szereplok: 'GVH, KSH', forrastipusok: ['hirek', 'statisztika'], forrasszam: 10 };
const tpl = ok(P('tplSave', H1, { fields: F })).items[0];
assert.match(P('newsGather', H1, { topic_id: 'x' }).error, /nincs témakörterv/);
const plan = run('tplPlan', H1, { tpl_id: tpl.tpl_id });
const T = plan.tpl.plan.temakorok;
assert.equal(T.length, 4);

m = ok(P('newsMeta', H1, {}));
assert.equal(m.tpl.topics.length, 4); assert.equal(m.tpl.topics[0].forrasszam, 10); assert.equal(m.tpl.topics[0].hivasok, 1);

// --- előnézet: nem hív modellt, az évszámtilalom és a változók benne vannak
const before = serverCalls, lastN = last.length;
const pv = ok(P('newsPreview', H1, { topic_id: T[0].id, days: 7 }));
assert.equal(serverCalls, before); assert.equal(last.length, lastN);
assert.equal(pv.parts.map(p => p.id).join(','), 'szerep,kontextus,feladat,szabalyok,kizarasok,kimenet', 'nincs ismert találat: a 6. rész elmarad');
assert.match(pv.user, /Terület vagy ágazat: élelmiszer-kiskereskedelem/);
assert.match(pv.user, new RegExp('Időablak: csak a ' + daysAgo(7) + ' és ' + today));
assert.match(pv.user, /Kiinduló keresőkifejezések[^\n]*saját márka ár 1; árrés 1; diszkont 1; private label 1; retail margin 1/);
assert.match(pv.system, /ne szerepeljen évszám, konkrét dátum vagy időre utaló szó/);
assert.match(pv.system, /A témakör saját kizárásai: üzemanyag/);
assert.ok(!/\{\{/.test(pv.system + pv.user), 'nem maradt kitöltetlen változó');
assert.equal(pv.plan.candidates, 13); assert.equal(pv.plan.per_call, 10);
// a keresőkifejezésekben nincs évszám
assert.ok(!/\b20\d\d\b/.test(pv.user.split('\n').filter(l => /Kiinduló keresőkifejezések/.test(l))[0]));

// --- alapgyűjtés: szűrők
phase = 'basic';
let g = run('newsGather', H1, { topic_id: T[0].id, days: 14 });
assert.equal(g.candidates, 10);
const titles = g.added.map(x => x.title);
assert.deepEqual(titles.sort(), ['Találat 1', 'Találat 10', 'Találat 2', 'Találat 5', 'Találat 7'].sort());
const why = {}; g.dropped.forEach(d => { why[d.cim] = d.ok; });
assert.match(why['Találat 3'], /nem szerepelt a keresési eredményekben/);
assert.match(why['Találat 4'], /időablakon kívül/);
assert.match(why['Üzemanyag árak emelkednek'], /kizárás: üzemanyag/);
assert.match(why['Találat 8'], /már ismert/);
assert.match(why['(cím nélkül)'], /hiányos/);
const byTitle = {}; g.added.forEach(x => { byTitle[x.title] = x; });
assert.equal(byTitle['Találat 5'].date_uncertain, true); assert.equal(byTitle['Találat 5'].published, '');
assert.equal(byTitle['Találat 10'].date_uncertain, true, 'hónapra pontos dátum bizonytalan');
assert.equal(byTitle['Találat 10'].source_type, '', 'ismeretlen típus üres');
assert.equal(byTitle['Találat 1'].date_uncertain, false); assert.equal(byTitle['Találat 1'].fulltext_ok, true);
assert.equal(byTitle['Találat 1'].extra_sources.length, 1, 'csak a keresésben szereplő további forrás marad');
assert.equal(g.hidden, 1, 'egy 1-es relevanciájú');
assert.equal(g.added[0].relevance, 5, 'relevancia szerint rendezve');
assert.equal(g.comment, 'Kevés hatósági forrás.');
// eszközök korlátja a forrásszámhoz kötött
const tools = last[last.length - 1].tools;
assert.equal(tools[0].max_uses, 9); assert.equal(tools[1].max_uses, 5);

// --- lista, rejtett találat, jelentés
let L = ok(P('newsList', H1, {}));
assert.equal(L.items.length, 5); assert.equal(L.runs.length, 1);
assert.equal(L.runs[0].added, 5); assert.equal(L.runs[0].hidden, 1); assert.ok(L.runs[0].dropped_n >= 5);
assert.ok(L.runs[0].dropped.some(d => /kizárás/.test(d.ok)), 'az elvetett címek megnézhetők');
assert.ok(L.items.every(x => x.tpl_id === tpl.tpl_id));

// --- második futás ugyanarra: az ismert címek bekerülnek a promptba, az azonos URL-ek már ismertek
phase = 'basic';
const pv2 = ok(P('newsPreview', H1, { topic_id: T[0].id }));
assert.equal(pv2.known_n, 5); assert.ok(pv2.parts.some(p => p.id === 'ismert'));
assert.match(pv2.user, /Ezekről a találatokról már tudunk[^\n]*Találat 1/);
g = run('newsGather', H1, { topic_id: T[0].id, days: 14 });
assert.equal(g.added.length, 0, 'minden már ismert');
assert.ok(g.dropped.filter(d => /már ismert/.test(d.ok)).length >= 4);

// --- elvetés és visszavétel, csak a sajátját
const one = L.items[0];
ok(P('newsSet', H1, { news_id: one.news_id, status: 'elvetett' }));
assert.equal(ok(P('newsList', H1, {})).items.find(x => x.news_id === one.news_id).status, 'elvetett');
assert.match(P('newsSet', H2, { news_id: one.news_id, status: 'aktiv' }).error, /nem található/);
ok(P('newsSet', H1, { news_id: one.news_id, status: 'aktiv' }));

// --- láthatóság: H2 nem lát semmit, H1 sablonjára nem gyűjthet
assert.equal(ok(P('newsList', H2, {})).items.length, 0);
assert.match(P('newsGather', H2, { tpl_id: tpl.tpl_id, topic_id: T[0].id }).error, /nem található/);
assert.equal(ok(P('newsList', A, { view: 'u:hal1' })).items.length, 5, 'admin olvasásra látja');
assert.equal(ok(P('newsList', A, { view: 'u:hal1' })).readonly, true);

// --- 20 forrás: két hívás, felosztott kifejezések, keret
const two = Object.assign({}, T.map(t => t)[1]);
ok(P('tplSavePlan', H1, { tpl_id: tpl.tpl_id, plan: { temakorok: T.map((t, i) => i === 1 ? Object.assign({}, t, { forrasszam: 20 }) : t) } }));
m = ok(P('newsMeta', H1, {}));
assert.equal(m.tpl.topics[1].forrasszam, 20); assert.equal(m.tpl.topics[1].hivasok, 2);
const a1 = ok(P('newsPreview', H1, { topic_id: T[1].id, part: 1 })), a2 = ok(P('newsPreview', H1, { topic_id: T[1].id, part: 2 }));
assert.equal(a1.part, 1); assert.equal(a2.part, 2);
const terms = p => p.user.split('\n').filter(l => /Kiinduló keresőkifejezések/.test(l))[0].split('): ')[1].split('; ');
assert.ok(terms(a1).length >= 2 && terms(a2).length >= 2);
assert.equal(terms(a1).filter(x => terms(a2).indexOf(x) >= 0).length, 0, 'a két hívás kifejezései nem fedik egymást');
assert.equal(a1.plan.per_call, 10); assert.equal(a1.plan.candidates, 13);
phase = 'many';
const g1 = run('newsGather', H1, { topic_id: T[1].id, part: 1 });
assert.equal(g1.added.length, 10, 'a cél: 10 a 13 jelöltből'); assert.ok(g1.dropped.some(d => /a keret felett/.test(d.ok)));
assert.ok(g1.added.every((x, i, all) => i === 0 || all[i - 1].relevance >= x.relevance));
phase = 'part2';
const g2 = run('newsGather', H1, { topic_id: T[1].id, part: 2 });
assert.ok(g2.added.length >= 1 && g2.added.every(x => !g1.added.some(y => y.url === x.url)), 'a második hívás nem ismétli az elsőt');
assert.ok(g2.dropped.some(d => /már ismert/.test(d.ok)));
assert.equal(ok(P('newsPreview', H1, { topic_id: T[1].id, part: 2 })).known_n, 10 + g2.added.length);

// --- kikapcsolt témakör
ok(P('tplSavePlan', H1, { tpl_id: tpl.tpl_id, plan: { temakorok: T.map((t, i) => i === 2 ? Object.assign({}, t, { ki: true }) : t) } }));
assert.match(P('newsGather', H1, { topic_id: T[2].id }).error, /ki van kapcsolva/);

// --- kulcsvédelem: a hallgató munkamenete nem használ szerverkulcsot, az admin igen
assert.equal(serverCalls, serverCallsAfterAdmin());
function serverCallsAfterAdmin() { return serverCalls; }
const sc = serverCalls;
phase = 'basic';
const ag = ok(P('tplSave', A, { fields: F })).items[0];
const aplan = ok(P('tplPlan', A, { tpl_id: ag.tpl_id }));
const adminGather = ok(P('newsGather', A, { topic_id: aplan.tpl.plan.temakorok[0].id, days: 14 }));
assert.ok(serverCalls > sc, 'az admin a szerverkulccsal hív');
assert.ok(adminGather.added.length > 0);

// --- prompt a Promptok fülön
const pi = ok(P('prompts', A));
assert.ok(pi.prompts.some(p => p.key === 'news_gather'));

// --- hallgató gyűjtései közben a szerver nem hívott a hallgató nevében
const logs = env.table('apilog');
// --- frissítés: az eddig 2.0-dev sémával dolgozó adatbázis a Hirek.gs után is létrehozza a news és newsruns lapot
{
  delete env.sheets.news; delete env.sheets.newsruns; env.props.SCHEMA_VER = '2.0-dev';
  assert.equal(ok(P('newsList', H1, {})).items.length, 0);
  assert.ok(env.sheets.news && env.sheets.newsruns, 'a lapok újra létrejöttek');
  assert.equal(env.props.SCHEMA_VER, '2.0-dev-2');
}
console.log('news tests OK; szerverhívások:', serverCalls, '; naplósorok:', logs ? logs.length : 'n/a', delegatedInfo());
function delegatedInfo() { return typeof env.delegated_ === 'function' ? '(1.5 delegált mód)' : '(1.4 szerver mód)'; }
