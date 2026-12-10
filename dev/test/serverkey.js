// Szerver kulcs engedélyezése hallgatónak (Kod.gs): kapcsoló, napi keret, Opus tiltás, saját kulcs elsőbbsége.
const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = ['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Feed.gs', 'Sci.gs', 'Melyfuras.gs', 'Elemzes.gs', 'Terv.gs'].map(f => SRC + '/' + f);

let serverClaude = 0, lastModel = '';
const body = () => ({ content: [{ type: 'text', text: JSON.stringify({ temakorok: [
  { nev: 'Keresletelőrejelzés', leiras: 'L', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['keresletelőrejelzés'], kereses_en: ['demand forecasting'], openalex: ['demand forecasting'], kizarasok: [] },
  { nev: 'Saját márka', leiras: 'L', kapcsolat_a_temahoz: 'k', tempo: 'gyors', kereses_hu: ['saját márka'], kereses_en: ['private label'], openalex: ['private label'], kizarasok: [] },
  { nev: 'Ár', leiras: 'L', kapcsolat_a_temahoz: 'k', tempo: 'gyors', kereses_hu: ['ár'], kereses_en: ['price'], openalex: ['price'], kizarasok: [] }], megjegyzes: '' }) }],
  stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 1500 } });
const env = makeEnv(files, (kind, url, opt) => { serverClaude++; lastModel = JSON.parse(opt.payload).model; return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body()) }; });
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };

ok(P('setup', null, { username: 'admin', display_name: 'A', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
['hal1', 'hal2'].forEach(u => ok(P('addUser', A, { username: u, display_name: u, role: 'felhasznalo', password: 'jelszo123456' })));
const H1 = ok(P('login', null, { username: 'hal1', password: 'jelszo123456' })).token;
const H2 = ok(P('login', null, { username: 'hal2', password: 'jelszo123456' })).token;
const F = { nev: 'Dok', terulet: 'kiskereskedelem', szerep: 'kutató', tema: 'AI keresletelőrejelzés', kulcsfogalmak: 'gépi tanulás; keresletelőrejelzés; demand forecasting', nem_erdekli: 'e-sport', foldrajz: 'EU', nyelvek: ['hu', 'en'], forrasszam: 10 };
const t1 = ok(P('tplSave', H1, { fields: F })).items[0].tpl_id;
const t2 = ok(P('tplSave', H2, { fields: F })).items[0].tpl_id;

// alapállapot: engedély nélkül a hívás a böngészőre vár, a szerver nem hív
let r = P('tplPlan', H1, { tpl_id: t1 });
assert.ok(r.ok && r.data.__need && r.data.__need.kind === 'claude'); assert.equal(serverClaude, 0);
assert.equal(ok(P('home', H1, {})).serverKey, null);

// csak admin állíthatja
assert.match(P('setUserKey', H1, { username: 'hal1', on: true, daily_usd: '' }).error, /admin/);
assert.match(P('setUserKey', A, { username: 'admin', on: true, daily_usd: '' }).error, /adminnak/);
assert.match(P('setUserKey', A, { username: 'nincs', on: true, daily_usd: '' }).error, /nem található/);
assert.match(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: -1 }).error, /0 és 1000/);
assert.match(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: 'abc' }).error, /0 és 1000/);

// engedélyezés, alapértelmezett keret
let us = ok(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: '' }));
let u1 = us.filter(u => u.username === 'hal1')[0], u2 = us.filter(u => u.username === 'hal2')[0];
assert.equal(u1.server_key, true); assert.equal(u1.daily_usd, null); assert.equal(u1.limit_usd, 1); assert.equal(u1.used_usd, 0);
assert.equal(u2.server_key, false);
assert.equal(us.filter(u => u.username === 'admin')[0].limit_usd, null);
let h = ok(P('home', H1, {})); assert.deepEqual(h.serverKey, { limit: 1, used: 0 });
assert.equal(ok(P('home', H2, {})).serverKey, null);

// engedéllyel a szerver hív, a munkamenet újrabejelentkezés nélkül is érvényesíti
let d = ok(P('tplPlan', H1, { tpl_id: t1 }));
assert.ok(!d.__need); assert.equal(serverClaude, 1); assert.equal(lastModel, 'claude-sonnet-5-5');
let calls = env.table('api_calls').filter(c => c.user === 'hal1');
assert.equal(calls.length, 1); assert.equal(calls[0].key, 'szerver'); assert.ok(Number(calls[0].cost_usd) > 0);
// a másik hallgatónak továbbra sincs
assert.ok(ok(P('tplPlan', H2, { tpl_id: t2 })).__need); assert.equal(serverClaude, 1);

// Opus a szerver kulcsával nem választható
assert.match(P('tplPlan', H1, { tpl_id: t1, model: 'claude-opus-5-5' }).error, /admin vagy saját API-kulccsal/);
assert.equal(serverClaude, 1);

// saját kulcs elsőbbsége: _own jelzéssel a böngésző hív, és az Opus is választható
r = P('tplPlan', H1, { tpl_id: t1, _own: true });
assert.ok(r.ok && r.data.__need); assert.equal(serverClaude, 1);
r = P('tplPlan', H1, { tpl_id: t1, model: 'claude-opus-5-5', _own: true });
assert.ok(r.ok && r.data.__need); assert.equal(r.data.__need.payload.model, 'claude-opus-5-5');
// _own nem adhat több jogot: engedély nélkül is csak a böngészőre vár
assert.ok(ok(P('tplPlan', H2, { tpl_id: t2, _own: true })).__need);

// napi keret: a következő hívás elfér (0.023 < 0.03), utána elfogy
ok(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: 0.03 }));
assert.deepEqual(ok(P('home', H1, {})).serverKey, { limit: 0.03, used: 0.023 });
ok(P('tplPlan', H1, { tpl_id: t1 })); assert.equal(serverClaude, 2);
assert.match(P('tplPlan', H1, { tpl_id: t1 }).error, /mai szerverkulcsos keretedet \(0.03 USD\)/); assert.equal(serverClaude, 2);
// kimerült keretnél a saját kulcs továbbra is használható
assert.ok(ok(P('tplPlan', H1, { tpl_id: t1, _own: true })).__need);
// 0 keret: azonnal tiltott; a keret emelése feloldja
ok(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: 0 }));
assert.match(P('tplPlan', H1, { tpl_id: t1 }).error, /keretedet/);
ok(P('setUserKey', A, { username: 'hal1', on: true, daily_usd: 5 }));
ok(P('tplPlan', H1, { tpl_id: t1 })); assert.equal(serverClaude, 3);

// globális napi keret is érvényes
env.setCfg_(env.db_(), 'DAILY_CAP_USD', 0.01, '');
assert.match(P('tplPlan', H1, { tpl_id: t1 }).error, /napi API-keretet/);
env.setCfg_(env.db_(), 'DAILY_CAP_USD', 10, '');

// letiltás azonnal hat
ok(P('setUserKey', A, { username: 'hal1', on: false, daily_usd: '' }));
assert.ok(ok(P('tplPlan', H1, { tpl_id: t1 })).__need); assert.equal(serverClaude, 3);
assert.equal(ok(P('home', H1, {})).serverKey, null);
// az admin saját működése változatlan
const ta = ok(P('tplSave', A, { fields: F })).items[0].tpl_id;
assert.ok(!ok(P('tplPlan', A, { tpl_id: ta })).__need); assert.equal(serverClaude, 4);
console.log('Szerver kulcs engedély: minden teszt rendben (szerveroldali hívás: ' + serverClaude + ')');
