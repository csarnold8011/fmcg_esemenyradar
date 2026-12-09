const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/src';
const files = (process.env.FILES || 'Kod.gs,Kutatoi.gs,Jovokep.gs,Sablon.gs').split(',').map(f => SRC + '/' + f);

let last = [];
function topic(n, extra) {
  return Object.assign({ nev: 'Témakör ' + n, leiras: 'Leírás ' + n, kapcsolat_a_temahoz: 'k', tempo: n % 2 ? 'gyors' : 'lassu',
    kereses_hu: ['saját márka ár ' + n, 'árrés ' + n], kereses_en: ['private label ' + n], openalex: ['private label pricing'], kizarasok: [] }, extra || {});
}
function claudeBody(p) {
  const sys = String(p.system || ''), u = String((p.messages[0] || {}).content || '');
  last.push({ sys, u, model: p.model, tools: p.tools });
  let obj;
  if (/Kutatásmódszertani tanácsadó vagy\. Gyakorló vezetőket/.test(sys)) obj = { temakorok: [1, 2, 3, 4, 5, 6].map(n => topic(n)).concat([{ nev: '', kereses_hu: [] }]), megjegyzes: 'logika' };
  else if (/egyik témakörét dolgozod át/.test(sys)) obj = { temakor: topic(99, { nev: 'Új témakör' }) };
  else throw new Error('ismeretlen prompt: ' + sys.slice(0, 80));
  return { content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 500 } };
}
let serverCalls = 0;
const env = makeEnv(files, (kind, url, opt) => {
  serverCalls++;
  const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post;
function ok(r) { if (!r.ok) throw new Error(r.error); return r.data; }
const delegated = typeof env.delegated_ === 'function';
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
assert.equal(ok(P('home', A, {})).version, '2.0-dev');

const meta = ok(P('tplMeta', H1, {}));
assert.equal(meta.fields.length, 12); assert.equal(meta.srcDefault, 10); assert.equal(meta.srcMax, 20);

// --- ellenőrzés
assert.match(P('tplSave', H1, { fields: { nev: 'X', terulet: 'a', tema: 'b', kulcsfogalmak: 'egy, kettő' } }).error, /legalább 3/);
assert.match(P('tplSave', H1, { fields: { nev: 'X', tema: 'b', kulcsfogalmak: 'a,b,c' } }).error, /Terület/);
const F = { nev: 'Doktori téma', terulet: 'élelmiszer-kiskereskedelem', szerep: 'kategóriamenedzser', tema: 'Saját márka árazása infláció idején',
  kulcsfogalmak: 'saját márka\nárérzékenység; infláció, promóció', erdekli: 'árszabályozás', nem_erdekli: 'e-kereskedelmi logisztika',
  foldrajz: 'Magyarország és EU', nyelvek: ['hu', 'en', 'xx'], szereplok: 'GVH, KSH', forrastipusok: ['hirek', 'statisztika'], forrasszam: 50 };
let r = ok(P('tplSave', H1, { fields: F }));
assert.equal(r.items.length, 1); assert.equal(r.items[0].active, true, 'az első sablon aktív');
const t1 = r.items[0];
assert.deepEqual(t1.fields.kulcsfogalmak, ['saját márka', 'árérzékenység', 'infláció', 'promóció']);
assert.deepEqual(t1.fields.nyelvek, ['hu', 'en']); assert.equal(t1.fields.forrasszam, 20, 'felső korlát 20');
r = ok(P('tplSave', H1, { fields: Object.assign({}, F, { nev: 'Munkahelyi figyelés', forrasszam: '' }) }));
assert.equal(r.items.length, 2); assert.equal(r.items[1].active, false); assert.equal(r.items[1].fields.forrasszam, 10, 'alapérték 10');
const t2 = r.items[1];

// --- aktiválás: egyszerre egy
r = ok(P('tplActivate', H1, { tpl_id: t2.tpl_id }));
assert.deepEqual(r.items.map(x => x.active), [false, true]);
r = ok(P('tplActivate', H1, { tpl_id: t1.tpl_id }));
assert.deepEqual(r.items.map(x => x.active), [true, false]);

// --- láthatóság: hal2 nem látja, nem módosíthatja
assert.equal(ok(P('tplList', H2, {})).items.length, 0);
assert.ok(!P('tplActivate', H2, { tpl_id: t1.tpl_id }).ok);
assert.ok(!P('tplPlan', H2, { tpl_id: t1.tpl_id }).ok);
assert.ok(!P('tplDelete', H2, { tpl_id: t1.tpl_id }).ok);
assert.ok(!P('tplPreview', H2, { tpl_id: t1.tpl_id }).ok);
assert.equal(ok(P('tplList', H2, { view: 'u:hal1' })).items.length, 0, 'hallgató nem nézhet másét');
const av = ok(P('tplList', A, { view: 'u:hal1' }));
assert.equal(av.items.length, 2); assert.equal(av.readonly, true);
assert.equal(ok(P('tplList', A, {})).items.length, 0);

// --- előnézet: a sablon mezői a promptban, hívás nélkül
last = [];
const pv = ok(P('tplPreview', H1, { tpl_id: t1.tpl_id, key: 'tpl_plan' }));
assert.equal(last.length, 0, 'az előnézet nem hív modellt');
assert.match(pv.user, /Doktori téma \(munkacím\): Saját márka árazása infláció idején/);
assert.match(pv.user, /Kulcsfogalmak: saját márka; árérzékenység; infláció; promóció/);
assert.match(pv.user, /A források nyelve: magyar, angol/);
assert.match(pv.user, /Forrástípusok: Hírek és sajtó, Statisztikák és adatközlések/);
assert.ok(!/újragenerálás/.test(pv.user), 'első tervnél nincs újragenerálási rész');
assert.deepEqual(pv.parts.map(p => p.id), ['szerep', 'kontextus', 'feladat', 'szabalyok', 'kizarasok', 'kimenet']);
assert.match(pv.system, /^Kutatásmódszertani tanácsadó vagy/); assert.match(pv.system, /"temakorok":\[/);
assert.ok(pv.system.indexOf('1. Szerep') < 0, 'a címkék nem kerülnek a promptba');

// --- témakörterv
last = []; serverCalls = 0;
const pl = delegated ? run('tplPlan', H1, { tpl_id: t1.tpl_id }) : ok(P('tplPlan', H1, { tpl_id: t1.tpl_id }));
if (delegated) assert.equal(serverCalls, 0, 'hallgatói munkamenetben a szerver nem hív külső API-t');
assert.equal(last.length, 1); assert.equal(last[0].model, 'claude-sonnet-5-5'); assert.ok(!last[0].tools, 'nincs webkeresés');
assert.equal(last[0].u, pv.user, 'a futtatás pontosan az előnézetet küldi');
assert.equal(last[0].sys, pv.system);
const plan = pl.tpl.plan;
assert.equal(plan.temakorok.length, 6, 'a hiányos témakör kiesik');
assert.ok(plan.temakorok.every(t => /^K[0-9a-f]{6}$/.test(t.id)));
assert.equal(plan.megjegyzes, 'logika'); assert.equal(plan.kezi, false);
const calls = env.table('api_calls');
assert.equal(calls[calls.length - 1].purpose, 'sablon:temakorterv');

// --- újragenerálás indoklással: előző terv és kérés a promptban; történet
last = [];
const pv2 = ok(P('tplPreview', H1, { tpl_id: t1.tpl_id, key: 'tpl_plan', indoklas: 'kevésbé hírszerű, inkább szabályozás' }));
assert.match(pv2.user, /Az előző terv témakörei: Témakör 1; Témakör 2/);
assert.match(pv2.user, /A hallgató kérése: kevésbé hírszerű, inkább szabályozás/);
assert.ok(pv2.parts.some(p => p.id === 'ujra'));
const pl2 = delegated ? run('tplPlan', H1, { tpl_id: t1.tpl_id, indoklas: 'kevésbé hírszerű, inkább szabályozás' }) : ok(P('tplPlan', H1, { tpl_id: t1.tpl_id, indoklas: 'kevésbé hírszerű, inkább szabályozás' }));
assert.equal(last[last.length - 1].u, pv2.user);
assert.equal(pl2.tpl.history.length, 1); assert.equal(pl2.tpl.history[0].n, 6);
assert.equal(pl2.tpl.plan.indoklas, 'kevésbé hírszerű, inkább szabályozás');
const pv3 = ok(P('tplPreview', H1, { tpl_id: t1.tpl_id, key: 'tpl_plan' }));
assert.match(pv3.user, /A hallgató kérése: nincs külön kérés/);

// --- egy témakör újragenerálása: azonosító és forrásszám megmarad, többi témakör a promptban
let p2 = pl2.tpl.plan;
p2.temakorok[0].forrasszam = 15;
p2.temakorok[2].ki = true;
const sp = ok(P('tplSavePlan', H1, { tpl_id: t1.tpl_id, plan: p2 }));
assert.equal(sp.tpl.plan.temakorok[0].forrasszam, 15); assert.equal(sp.tpl.plan.temakorok[2].ki, true); assert.equal(sp.tpl.plan.kezi, true);
const tid = sp.tpl.plan.temakorok[0].id;
last = [];
const tpv = ok(P('tplPreview', H1, { tpl_id: t1.tpl_id, key: 'tpl_topic', topic_id: tid, indoklas: 'uniós szabályozás is' }));
assert.match(tpv.user, /Feladat: írd újra ezt a témakört: Témakör 1: Leírás 1/);
assert.match(tpv.user, /Témakör 2: Leírás 2 \| Témakör 3/); assert.ok(!/Témakör 1: Leírás 1 \|/.test(tpv.user.split('többi témaköre')[1]));
assert.match(tpv.user, /A hallgató kérése ehhez a témakörhöz: uniós szabályozás is/);
const tt = delegated ? run('tplTopic', H1, { tpl_id: t1.tpl_id, topic_id: tid, indoklas: 'uniós szabályozás is' }) : ok(P('tplTopic', H1, { tpl_id: t1.tpl_id, topic_id: tid, indoklas: 'uniós szabályozás is' }));
assert.equal(last[last.length - 1].u, tpv.user);
assert.equal(tt.topic.id, tid); assert.equal(tt.topic.nev, 'Új témakör'); assert.equal(tt.topic.forrasszam, 15);
assert.equal(tt.tpl.plan.temakorok.length, 6); assert.equal(tt.tpl.plan.temakorok[1].nev, 'Témakör 2');
const tpv2 = ok(P('tplPreview', H1, { tpl_id: t1.tpl_id, key: 'tpl_topic', topic_id: tid }));
assert.ok(!tpv2.parts.some(p => p.id === 'ujra')); assert.ok(!/A hallgató kérése/.test(tpv2.user));

// --- kézi szerkesztés: ellenőrzés, új témakör, forrásszám-korlát
let p3 = JSON.parse(JSON.stringify(tt.tpl.plan));
p3.temakorok.push({ nev: 'Saját témakör', leiras: 'x', kereses_hu: 'egy\nkettő', kereses_en: [], forrasszam: 99 });
let sp3 = ok(P('tplSavePlan', H1, { tpl_id: t1.tpl_id, plan: p3 }));
const nt = sp3.tpl.plan.temakorok[6];
assert.deepEqual(nt.kereses_hu, ['egy', 'kettő']); assert.equal(nt.forrasszam, 20); assert.ok(/^K/.test(nt.id));
p3.temakorok.push({ nev: 'Üres', kereses_hu: [] });
assert.match(P('tplSavePlan', H1, { tpl_id: t1.tpl_id, plan: p3 }).error, /legalább egy keresőkifejezést/);
assert.match(P('tplSavePlan', H1, { tpl_id: t1.tpl_id, plan: { temakorok: [{ nev: '', kereses_hu: ['a'] }] } }).error, /neve/);
assert.ok(sp3.tpl.history.length <= 5);

// --- másolás, törlés, korlát
const cp = ok(P('tplCopy', H1, { tpl_id: t1.tpl_id }));
assert.equal(cp.items.length, 3); assert.equal(cp.items[2].name, 'Doktori téma (másolat)'); assert.equal(cp.items[2].plan.temakorok.length, 7); assert.equal(cp.items[2].active, false);
const del = ok(P('tplDelete', H1, { tpl_id: t1.tpl_id }));
assert.equal(del.items.length, 2); assert.ok(del.items.every(x => !x.active), 'az aktív törlése után nincs aktív');
assert.equal(ok(P('tplList', H1, {})).items.length, 2);
for (let i = 0; i < 8; i++) ok(P('tplSave', H1, { fields: Object.assign({}, F, { nev: 'S' + i }) }));
assert.match(P('tplSave', H1, { fields: F }).error, /Legfeljebb 10/);

// --- promptok a Promptok fülön, szerkeszthetők, a hét részes váz
const pi = ok(P('prompts', A, {}));
const tp = pi.prompts.filter(p => p.key === 'tpl_plan')[0];
assert.deepEqual(tp.parts.map(p => p.label), ['1. Szerep', '2. Kutatói kontextus', '3. Feladat', '4. Minőségi szabályok', '5. Kizárások', '6. Újragenerálási kérés', '7. Kimeneti formátum']);
const parts = {}; tp.parts.forEach(p => parts[p.id] = p.dflt);
parts.szerep = 'Módosított szerep. Kutatásmódszertani tanácsadó vagy. Gyakorló vezetőket segítesz.';
ok(P('savePrompt', A, { key: 'tpl_plan', parts }));
assert.match(ok(P('tplPreview', H2.length ? A : A, { tpl_id: cp.items[2].tpl_id, key: 'tpl_plan' })).system, /^Módosított szerep/);
parts.kontextus = parts.kontextus.replace('{{tema}}', '{{ismeretlen}}');
assert.match(P('savePrompt', A, { key: 'tpl_plan', parts }).error, /ismeretlen/);
assert.ok(pi.prompts.some(p => p.key === 'tpl_topic'));

// --- a régi funkciók továbbra is betöltődnek
assert.ok(ok(P('home', H1, {})).topics.length >= 7);
console.log('SABLON HÁTTÉR OK (' + (delegated ? '1.5, delegált' : '1.4.1, szerverkulcs') + ')');
