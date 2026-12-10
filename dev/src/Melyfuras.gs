/**
 * Eseményradar 2.0: Mélyfúrás (külön fájl: Melyfuras.gs, a Sci.gs UTÁN és az Elemzes.gs ELŐTT)
 *
 * A hallgató a Hírek és szakmai források fülön már összegyűjtött és AI-val értékelt tételek közül kijelöl egyet vagy többet (legfeljebb 6),
 * és a modell egy hívásban mélyebben elemzi őket: tételenkénti kivonat és kulcsállítások, a tételek összevetése, kutatási változók,
 * nyitott kérdések. Kapcsolóra a modell webkereséssel további, kapcsolódó forrásokat is keres (csak a ténylegesen megtalált oldal kerülhet be).
 * Az eredmény az `dives` lapra kerül, és az Elemzés (és onnan a Kutatási terv) is felhasználja.
 *
 * Alapelvek: a modellhívás a közös callClaudeRaw_ függvényen megy (saját kulcsos mód), és előtte csak a cikkszöveg-gyorsítótár íródik
 * (a feedRead_ ismételhető, már beolvasott szövegnél nem csinál semmit); a tételekre csak a megadott sorszámokkal lehet hivatkozni.
 */

if (typeof PROMPTS.sci_rank === 'undefined') throw new Error('A Melyfuras fájlnak a Sci fájl után kell következnie.');

APP_VERSION = '2.0-dev-9';

SCHEMA.dives = ['dv_id', 'tpl_id', 'owner', 'created_at', 'items_json', 'params_json', 'item_count', 'model', 'prompt_ver', 'ok', 'cost_usd', 'ms',
  'content_json', 'content_json2', 'content_json3'];

CONFIG_V13.push(
  { key: 'MODEL_DIVE', value: 'claude-sonnet-5-5', note: 'Mélyfúrás: az alapértelmezett modell' },
  { key: 'DV_TEXT_MAX', value: 3500, note: 'Mélyfúrás: egy tételből legfeljebb ennyi karakter szöveget kap a modell' }
);

var DV_MAX_ITEMS = 6;
var DV_WEB_USES = 6;
var DV_AN_MAX = 5;           // az elemzésbe legfeljebb ennyi (a legfrissebb) mélyfúrás kerül
var DV_ROLES = ['fuggo', 'magyarazo', 'kontroll', 'moderator', 'mediator', 'egyeb'];
var DV_KINDS = ['hir', 'mely', 'tud'];

var DV_VARS = {
  tetelek: 'a kijelölt tételek számozva (típus, cím, kiadó, kivonat, a rendelkezésre álló szöveg)',
  darab: 'a kijelölt tételek száma',
  fokusz: 'a hallgató szűkítő kérdése vagy fókusza (nem kötelező)',
  webmod: 'a webeszköz használatának szabálya (be- vagy kikapcsolva)'
};

PROMPTS.dv_run = {
  name: 'Mélyfúrás: kijelölt tételek mélyebb elemzése',
  where: 'Mélyfúrás fül: a kijelölt (AI-val már értékelt) hírek és tudományos cikkek egy hívásban: tételenkénti kivonat és kulcsállítás, összevetés, kutatási változók, nyitott kérdések, kapcsolóra webes kiegészítő források. Az eredmény az Elemzésbe is bekerül.',
  vars: tplVars_(DV_VARS),
  sample: tplSample_({
    tetelek: '[1] Típus: hír | Cím: Az UNFI kiterjeszti az AI-alapú előrejelzést a beszállítókra | Kiadó: Distribution Strategy | Megjelenés: 2026-12-08\nSzöveg: A nagykereskedő bejelentette...\n\n[2] Típus: tudományos cikk | Cím: Machine learning for grocery demand forecasting\nAbsztrakt: We study...',
    darab: '2', fokusz: 'a külső változók szerepe', webmod: 'A webeszköz használata engedélyezett: legfeljebb 6 keresés.'
  }),
  parts: [
    { id: 'szerep', label: '1. Szerep', role: 'system',
      text: 'Kutatási elemző és témavezetői tanácsadó vagy. Egy gyakorló vezető doktori kutatásához mélyebben elemzel néhány kiválasztott, már begyűjtött forrást: hírt és tudományos cikket. Magyarul írsz, és csak azt, ami a kapott szövegekben (vagy az általad megnyitott oldalakon) valóban szerepel.' },
    { id: 'kontextus', label: '2. Kutatói kontextus', role: 'user',
      req: ['terulet', 'tema', 'kulcsfogalmak'],
      help: 'A {{...}} jelölések helyére a hallgató sablonjának mezői kerülnek. Az üres mező helyén ez áll: nincs megadva.',
      text: TPL_CONTEXT_TEXT },
    { id: 'feladat', label: '3. Feladat és a kijelölt tételek', role: 'user',
      req: ['tetelek'],
      help: 'A hallgató által kijelölt tételek és a hozzájuk tartozó, már letöltött szöveg (cikkszöveg vagy absztrakt), sorszámozva.',
      text: [
        'Feladat: elemezd mélyebben az alábbi {{darab}} tételt a doktori téma szempontjából. A hallgató szűkítő fókusza: {{fokusz}}.',
        '',
        'Kijelölt tételek:',
        '{{tetelek}}'
      ].join('\n') },
    { id: 'szabalyok', label: '4. Minőségi szabályok', role: 'system',
      text: [
        'Szabályok:',
        '1. Minden tételhez a megadott szöveg alapján írj magyar kivonatot és 2-5 kulcsállítást. Ha csak a cím és egy rövid kivonat áll rendelkezésre, azt a "bizonyitek" mezőben jelezd, és ne találj ki részleteket (számot, mintát, módszert).',
        '2. Az összevetésnél külön írd le, miben egyeznek, és miben mondanak ellent egymásnak a tételek; hivatkozz a sorszámokra. Ha csak egy tétel van, az összevetés üres lehet.',
        '3. A hírek fejleményeket, a tudományos cikkek kutatási eredményeket mutatnak: ezt a "miert_fontos" részben a doktori témához kapcsold.',
        '4. {{webmod}}',
        '5. Ne használj gondolatjelet (em dash) és gondolatjeles közbeékelést; vesszőt, zárójelet vagy külön mondatot használj.'
      ].join('\n') },
    { id: 'valtozok', label: '5. A kutatási változók szabályai', role: 'system',
      text: [
        'Kutatási változó: olyan mért vagy mérhető mennyiség, amelyet a tételek alapján egy doktori vizsgálatban érdemes használni.',
        'Minden változónál: "valtozo" (név), "szerep" (fuggo, magyarazo, kontroll, moderator, mediator vagy egyeb), "meres" (hogyan mérhető, milyen adatból), "forras" (a tételek sorszámai, amelyek alapján javasolod).',
        'Csak olyan változót javasolj, amelyre a tételekben vagy a megnyitott oldalakon van támpont. Legfeljebb 10 változó. A nyitott kérdések olyan kutatási kérdések, amelyeket a tételek nem válaszolnak meg (legfeljebb 5).'
      ].join('\n') },
    { id: 'kizarasok', label: '6. Kizárások', role: 'system',
      text: 'Amit a hallgató nem érdekel: {{nem_erdekli}}. Ilyen témájú megállapítást ne tegyél.' },
    { id: 'kimenet', label: '7. Kimeneti formátum', role: 'system', locked: true, output: true,
      help: 'A háttér ezt a JSON-szerkezetet ellenőrzi és tárolja. Ha a mezőnevek megváltoznak, az eredmény elvész.',
      text: [
        'A végén kizárólag egy JSON objektumot írj, magyarázó szöveg és kódblokk nélkül, ebben a szerkezetben (a forras mezők a tételek sorszámai):',
        '{"cim":string,"osszegzes":string (4-7 mondat),' +
        '"tetelek":[{"forras":szám,"kivonat":string (3-5 mondat),"kulcsallitasok":[string],"bizonyitek":string (1 mondat: mire épül: teljes szöveg, absztrakt vagy csak kivonat),"miert_fontos":string (1-2 mondat)}],' +
        '"osszevetes":{"egyezesek":[string],"ellentmondasok":[string]},' +
        '"kapcsolodo_forrasok":[{"cim":string,"url":string (a megnyitott vagy a keresésben szereplő valódi cím),"kiado":string,"datum":string (YYYY-MM-DD vagy üres),"mire_jo":string}] (webeszköz nélkül üres tömb),' +
        '"kutatasi_valtozok":[{"valtozo":string,"szerep":"fuggo|magyarazo|kontroll|moderator|mediator|egyeb","meres":string,"forras":[szám]}],' +
        '"nyitott_kerdesek":[string],"korlatok":string (2-3 mondat)}'
      ].join('\n') }
  ]
};
PROMPT_KEYS.push('dv_run');

ACTIONS.dvPreview = function (t, a) { return dvPreview_(t, a); };
ACTIONS.dvRun = function (t, a) { return dvRun_(t, a); };
ACTIONS.dvGet = function (t, a) { return dvGet_(t, a); };
ACTIONS.dvList = function (t, a) { return dvList_(t, a); };

/* =========================================================================
 * Segédfüggvények
 * ========================================================================= */

function dvItems_(a) {
  var seen = {}, out = [];
  (Array.isArray(a && a.items) ? a.items : []).forEach(function (x) {
    if (!x) return;
    var kind = String(x.kind), ref = String(x.ref || '');
    if (DV_KINDS.indexOf(kind) < 0 || !ref || seen[kind + ':' + ref]) return;
    seen[kind + ':' + ref] = true; out.push({ kind: kind, ref: ref });
  });
  if (!out.length) throw new Error('Jelölj ki legalább egy tételt.');
  if (out.length > DV_MAX_ITEMS) throw new Error('Egyszerre legfeljebb ' + DV_MAX_ITEMS + ' tétel jelölhető ki.');
  return out;
}

/** A kijelölt tételek: a kijelölés sorrendjében, 1-től számozva, a modellnek szánt szöveggel. Csak a saját, AI-val értékelt tétel megengedett. */
function dvSources_(ss, owner, ctx, items) {
  var only = {};
  items.forEach(function (x) { only[x.kind + ':' + x.ref] = true; });
  var o = { minRel: 1, days: 36500, feed: true, sci: true, deep: true, onlyRead: false, max: 1000, only: only };
  var col = anCollect_(ss, owner, ctx, anTopicIds_(ctx, null), o);
  var byKey = {};
  col.sources.forEach(function (x) { byKey[x.kind + ':' + x.ref] = x; });
  var textMax = Math.max(800, Number(cfgVal_(ss, 'DV_TEXT_MAX', 3500)) || 3500);
  var rows = { hir: {}, tud: {}, mely: {} };
  readTable_(ss, 'feed').forEach(function (r) { rows.hir[String(r.feed_id)] = r; });
  readTable_(ss, 'sci').forEach(function (r) { rows.tud[String(r.sci_id)] = r; });
  readTable_(ss, 'news').forEach(function (r) { rows.mely[String(r.news_id)] = r; });
  return items.map(function (it, i) {
    var x = byKey[it.kind + ':' + it.ref];
    if (!x) throw new Error('A(z) ' + (i + 1) + '. kijelölt tétel nem található, nem a tiéd, vagy még nincs AI-val értékelve.');
    var r = rows[it.kind][it.ref] || {}, text = '', basis = x.basis;
    if (it.kind === 'hir') {
      if (String(r.text_ok) === 'igen' && String(r.text || '').trim()) { text = String(r.text); basis = 'a letöltött cikkszöveg alapján'; }
      else text = [r.deep_summary, r.snippet].filter(function (v) { return String(v || '').trim(); }).join('\n');
    } else if (it.kind === 'mely') {
      text = [r.summary, r.why].filter(function (v) { return String(v || '').trim(); }).join('\n');
    } else {
      text = String(r.abstract || '').trim() ? String(r.abstract) : '';
      if (!text) basis = 'absztrakt nélkül, csak a cím és az AI-értékelés alapján';
    }
    return Object.assign({}, x, { n: i + 1, basis: basis, text: anText_(text, textMax) });
  });
}

function dvTextOf_(sources) {
  return sources.map(function (x) {
    var lines = ['[' + x.n + '] Típus: ' + AN_KIND_LABEL[x.kind] + ' | Témakör: ' + x.topic + ' | AI-relevancia: ' + x.rel + '/5',
      'Cím: ' + x.title + (x.title_orig && x.title_orig !== x.title ? ' (eredeti: ' + x.title_orig + ')' : ''),
      (x.kind === 'tud' ? 'Szerzők, folyóirat: ' : 'Kiadó: ') + (x.org || 'nincs megadva') + ' | Megjelenés: ' + (x.date || 'nincs megadva'),
      'Alap: ' + x.basis];
    if (x.sum) lines.push('Korábbi AI-kivonat: ' + x.sum);
    if (x.goal) lines.push('Kutatási cél (AI): ' + x.goal);
    if (x.method) lines.push('Adat és módszertan (AI): ' + x.method);
    lines.push(x.text ? (x.kind === 'tud' ? 'Absztrakt: ' : 'Szöveg: ') + x.text : 'Szöveg: nincs letöltve');
    return lines.join('\n');
  }).join('\n\n');
}

function dvVars_(ctx, sources, a) {
  var vars = tplPromptVars_(ctx.f);
  vars.tetelek = dvTextOf_(sources);
  vars.darab = String(sources.length);
  vars.fokusz = anText_(a.focus, 400) || 'nincs megadva';
  vars.webmod = a.use_web === true || String(a.use_web) === 'true' ?
    'A webeszköz használata engedélyezett: legfeljebb ' + DV_WEB_USES + ' keresés. Olyan kapcsolódó forrást keress (hivatalos adat, jelentés, további cikk), amely a tételeket kiegészíti. Csak olyan oldalt vegyél fel a "kapcsolodo_forrasok" közé, amelyet a keresésben ténylegesen megtaláltál.' :
    'A webeszköz nincs engedélyezve: csak a megadott tételekből dolgozz, a "kapcsolodo_forrasok" legyen üres tömb.';
  return vars;
}

/** A kijelölt feed-tételek szövegének letöltése (AI nélkül, gyorsítótár; a már beolvasott vagy Google átirányító találatot nem érinti). */
function dvFetchTexts_(token, ss, owner, ctx, items) {
  var ids = items.filter(function (x) { return x.kind === 'hir'; }).map(function (x) { return x.ref; });
  if (!ids.length) return;
  try { feedRead_(token, { feed_ids: ids }); } catch (e) { /* a mélyfúrás szöveg nélkül is elkészülhet */ }
}

function dvClean_(p, sources, useWeb, seen) {
  var n = sources.length, own = {};
  sources.forEach(function (x) { if (x.url) own[normUrl_(x.url)] = true; });
  var done = {};
  var tetelek = (Array.isArray(p.tetelek) ? p.tetelek : []).filter(function (t) {
    var k = Math.round(Number(t && t.forras));
    if (!(k >= 1 && k <= n) || done[k] || !anText_(t.kivonat, 5)) return false;
    done[k] = true; return true;
  }).map(function (t) {
    return { forras: Math.round(Number(t.forras)), kivonat: anText_(t.kivonat, 1500), kulcsallitasok: anArr_(t.kulcsallitasok, 5, 400),
      bizonyitek: anText_(t.bizonyitek, 250), miert_fontos: anText_(t.miert_fontos, 600) };
  }).sort(function (x, y) { return x.forras - y.forras; });
  var ov = p.osszevetes || {};
  var web = [], seenUrl = {}, droppedWeb = 0;
  (Array.isArray(p.kapcsolodo_forrasok) ? p.kapcsolodo_forrasok : []).forEach(function (w) {
    if (!w) return;
    var url = String(w.url || '').trim(), key = /^https?:\/\//i.test(url) ? normUrl_(url) : '';
    if (!useWeb || !key || !seen[key] || own[key] || seenUrl[key] || !anText_(w.cim, 3) || web.length >= 8) { droppedWeb++; return; }
    seenUrl[key] = true;
    web.push({ cim: anText_(w.cim, 300), url: url, kiado: anText_(w.kiado, 120), datum: anDate_(w.datum), mire_jo: anText_(w.mire_jo, 400) });
  });
  var seenVar = {};
  var vars = (Array.isArray(p.kutatasi_valtozok) ? p.kutatasi_valtozok : []).filter(function (v) {
    var nm = v ? anText_(v.valtozo, 120).toLowerCase() : '';
    if (!nm || seenVar[nm]) return false;
    seenVar[nm] = true; return true;
  }).slice(0, 10).map(function (v) {
    return { valtozo: anText_(v.valtozo, 120), szerep: DV_ROLES.indexOf(String(v.szerep)) >= 0 ? String(v.szerep) : 'egyeb', meres: anText_(v.meres, 400), forras: rbRefs_(v.forras, n) };
  });
  return { cim: anText_(p.cim, 200) || 'Mélyfúrás', osszegzes: anText_(p.osszegzes, 2500), tetelek: tetelek,
    osszevetes: { egyezesek: anArr_(ov.egyezesek, 5, 500), ellentmondasok: anArr_(ov.ellentmondasok, 5, 500) },
    kapcsolodo_forrasok: web, kutatasi_valtozok: vars, nyitott_kerdesek: anArr_(p.nyitott_kerdesek, 5, 400), korlatok: anText_(p.korlatok, 1000),
    _elvetett_web: droppedWeb, _hianyzo_tetel: n - tetelek.length };
}

function dvSummary_(r) {
  return { dv_id: String(r.dv_id), tpl_id: String(r.tpl_id), owner: String(r.owner), created_at: String(r.created_at), params: safeJson_(r.params_json, {}),
    item_count: Number(r.item_count) || 0, model: String(r.model || ''), prompt_ver: r.prompt_ver, cost_usd: Number(r.cost_usd) || 0, ms: Number(r.ms) || 0 };
}

/* =========================================================================
 * Műveletek
 * ========================================================================= */

/** args: {tpl_id, items:[{kind, ref}], focus, use_web}: a kitöltött előnézet, modellhívás nélkül. */
function dvPreview_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a), items = dvItems_(a);
  var sources = dvSources_(ss, s.u, ctx, items);
  var pr = renderPrompt_(ss, 'dv_run', dvVars_(ctx, sources, a));
  var def = PROMPTS.dv_run, cur = getPrompt_(ss, 'dv_run');
  var noText = sources.filter(function (x) { return x.kind === 'hir' && !x.text; }).length;
  return { key: 'dv_run', name: def.name, version: pr.version, system: pr.system, user: pr.user, learned_on: cur.learned_on,
    parts: def.parts.map(function (p) { return { id: p.id, label: p.label, role: p.role, locked: !!p.locked }; }),
    note: 'A hírek cikkszövegét a rendszer a futtatáskor tölti le (AI nélkül), ezért az előnézetben még csak a már letöltött szöveg szerepel.' + (noText ? '' : '') };
}

/** args: {tpl_id, items:[{kind, ref}] (legfeljebb 6), focus, use_web, model} */
function dvRun_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var ctx = anTplCtx_(ss, s, a), items = dvItems_(a), useWeb = a.use_web === true || String(a.use_web) === 'true';
  dvFetchTexts_(token, ss, s.u, ctx, items);
  var sources = dvSources_(ss, s.u, ctx, items);
  var cfg = config_(ss);
  var pr = renderPrompt_(ss, 'dv_run', dvVars_(ctx, sources, a));
  var model = pickModel_(a.model, cfg.MODEL_DIVE || 'claude-sonnet-5-5', s);
  var payload = { model: model, max_tokens: useWeb ? 12000 : 9000, system: pr.system, messages: [{ role: 'user', content: pr.user }] };
  if (useWeb) payload.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: DV_WEB_USES }, { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 3, max_content_tokens: 6000 }];
  var res = callClaudeRaw_(ss, s.u, 'melyfuras', payload);
  var seen = {};
  (res.body.content || []).forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach(function (x) { if (x && x.url) seen[normUrl_(x.url)] = true; });
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url) seen[normUrl_(b.content.url)] = true;
  });
  var p = parseJsonLoose_(res.text);
  if (!p || !anText_(p.osszegzes, 5)) {
    throw new Error('A mélyfúrás nem a várt szerkezetben érkezett' + (res.stop && res.stop !== 'end_turn' ? ' (' + res.stop + ')' : '') + '. Próbáld újra' + (res.stop === 'max_tokens' ? ', kevesebb tétellel.' : '.'));
  }
  var content = dvClean_(p, sources, useWeb, seen);
  content._csonka = res.stop === 'max_tokens';
  var id = 'DV' + Date.now() + Math.floor(Math.random() * 100), at = nowStr_();
  var params = { use_web: useWeb, focus: anText_(a.focus, 400) };
  var slim = sources.map(function (x) { return { n: x.n, kind: x.kind, ref: x.ref, topic: x.topic, rel: x.rel, date: x.date, title: x.title, org: x.org, url: x.url, basis: x.basis }; });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRow_(ss, 'dives', Object.assign({ dv_id: id, tpl_id: ctx.tpl_id, owner: s.u, created_at: at, items_json: JSON.stringify(slim), params_json: JSON.stringify(params), item_count: sources.length,
      model: model, prompt_ver: pr.version, ok: true, cost_usd: res.cost, ms: res.ms }, anCells_(content)));
  } finally { lock.releaseLock(); }
  return { dv: dvSummary_({ dv_id: id, tpl_id: ctx.tpl_id, owner: s.u, created_at: at, params_json: JSON.stringify(params), item_count: sources.length, model: model, prompt_ver: pr.version, cost_usd: res.cost, ms: res.ms }),
    content: content, sources: slim };
}

function dvRead_(ss, s, id) {
  var row = readTable_(ss, 'dives').filter(function (r) { return String(r.dv_id) === String(id); })[0];
  if (!row || (String(row.owner) !== s.u && s.r !== 'admin')) throw new Error('A mélyfúrás nem található.');
  return row;
}

function dvGet_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var row = dvRead_(ss, s, a.dv_id);
  return { dv: dvSummary_(row), content: anJoin_(row), sources: safeJson_(row.items_json, []) };
}

function dvList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var o = newsTplOf_(ss, s, a);
  if (!o.row) return { owner: o.who, readonly: o.who !== s.u, items: [] };
  var id = String(o.row.tpl_id);
  var rows = readTable_(ss, 'dives').filter(function (r) { return String(r.tpl_id) === id && String(r.owner) === o.who; })
    .sort(function (x, y) { return String(x.created_at) < String(y.created_at) ? 1 : -1; }).slice(0, 30);
  return { owner: o.who, readonly: o.who !== s.u, items: rows.map(function (r) {
    var x = dvSummary_(r), c = anJoin_(r);
    x.cim = c.cim || ''; x.valtozok = (c.kutatasi_valtozok || []).length; x.web = (c.kapcsolodo_forrasok || []).length;
    return x;
  }) };
}

/**
 * Az Elemzés számára: a sablon legfrissebb mélyfúrásai (legfeljebb DV_AN_MAX), szöveges kivonatként a modellnek és pillanatképként a jelentéshez.
 * A mélyfúrás tételeit az elemzés forráslistájának sorszámaira képezi (ha a tétel ott szerepel).
 */
function dvForAnalysis_(ss, owner, tplId, sources) {
  var idx = {};
  sources.forEach(function (x) { idx[x.kind + ':' + x.ref] = x.n; });
  var rows = readTable_(ss, 'dives').filter(function (r) { return String(r.owner) === owner && String(r.tpl_id) === String(tplId); })
    .sort(function (x, y) { return String(x.created_at) < String(y.created_at) ? 1 : -1; }).slice(0, DV_AN_MAX);
  var snaps = rows.map(function (r) {
    var c = anJoin_(r), items = safeJson_(r.items_json, []);
    return { dv_id: String(r.dv_id), created_at: String(r.created_at), cim: c.cim || 'Mélyfúrás', osszegzes: c.osszegzes || '', osszevetes: c.osszevetes || { egyezesek: [], ellentmondasok: [] },
      valtozok: c.kutatasi_valtozok || [], nyitott_kerdesek: c.nyitott_kerdesek || [], kapcsolodo_forrasok: c.kapcsolodo_forrasok || [],
      tetelek: items.map(function (x) { return { n: idx[x.kind + ':' + x.ref] || 0, title: x.title, url: x.url, kind: x.kind }; }) };
  });
  var text = snaps.map(function (d, i) {
    var lines = ['Mélyfúrás M' + (i + 1) + ': ' + d.cim, 'Összegzés: ' + d.osszegzes];
    var refs = d.tetelek.filter(function (t) { return t.n; }).map(function (t) { return t.n; });
    var other = d.tetelek.filter(function (t) { return !t.n; }).map(function (t) { return t.title; });
    lines.push('Érintett tételek: ' + (refs.length ? 'a forráslista [' + refs.join(', ') + '] sorszámú tételei' : 'nincs a forráslistán') + (other.length ? '; a listán nem szereplők: ' + other.join(' | ') : ''));
    if (d.osszevetes.egyezesek.length) lines.push('Egyezések: ' + d.osszevetes.egyezesek.join(' | '));
    if (d.osszevetes.ellentmondasok.length) lines.push('Ellentmondások: ' + d.osszevetes.ellentmondasok.join(' | '));
    if (d.valtozok.length) lines.push('Kutatási változók: ' + d.valtozok.map(function (v) { return v.valtozo + ' (' + v.szerep + ')'; }).join('; '));
    if (d.nyitott_kerdesek.length) lines.push('Nyitott kérdések: ' + d.nyitott_kerdesek.join(' | '));
    return lines.join('\n');
  }).join('\n\n');
  return { text: text || '(nincs mélyfúrás)', snapshots: snaps, count: rows.length };
}
