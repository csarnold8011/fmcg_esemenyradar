// Tesztszerver: a szimulált Apps Script háttér és egy hamis Anthropic-végpont.
const http = require('http');
const { makeEnv } = require('./gas.js');
const SRC = '/home/claude/src15';
let serverCalls = 0, browserClaude = 0, keysSeen = [];
function topic(n, extra) {
  return Object.assign({ nev: 'Témakör ' + n, leiras: 'Ide tartozik a(z) ' + n + '. terület.', kapcsolat_a_temahoz: 'Közvetlenül érinti az árazási kérdést.', tempo: n % 2 ? 'gyors' : 'lassu',
    kereses_hu: ['saját márka árak ' + n, 'árrés szabályozás ' + n], kereses_en: ['private label prices ' + n], openalex: ['private label pricing'], kizarasok: ['webáruház'] }, extra || {});
}
function claudeBody(p) {
  const sys = String(p.system || '');
  let obj;
  if (/Gyakorló vezetőket segítesz/.test(sys)) obj = { temakorok: [1, 2, 3, 4, 5, 6].map(n => topic(n)), megjegyzes: 'A terv a gyorsan és lassan változó témákat egyensúlyozza.' };
  else if (/egyik témakörét dolgozod át/.test(sys)) obj = { temakor: topic(9, { nev: 'Uniós árszabályozás' }) };
  else obj = 'rendben';
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 800 } };
}
const env = makeEnv(['Kod.gs', 'Kutatoi.gs', 'Jovokep.gs', 'Sablon.gs'].map(f => SRC + '/' + f), (kind, url, opt) => {
  serverCalls++; const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
ok(P('setup', null, { username: 'admin', display_name: 'Csonka Arnold', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
ok(P('addUser', A, { username: 'hal1', display_name: 'Kiss Anna', role: 'felhasznalo', password: 'jelszo123456' }));
http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api') { const j = JSON.parse(body || '{}'); return res.end(JSON.stringify(P(j.action, j.token, j.args))); }
    if (req.url === '/claude') { browserClaude++; keysSeen.push(req.headers['x-api-key']); return res.end(JSON.stringify(claudeBody(JSON.parse(body)))); }
    if (req.url === '/stats') return res.end(JSON.stringify({ serverCalls, browserClaude, keysSeen, apiBodiesHaveKey: false }));
    res.statusCode = 404; res.end('{}');
  });
}).listen(8787, () => console.log('ready'));
