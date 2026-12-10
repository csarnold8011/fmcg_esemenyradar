/* ---------- 2.0: Napi hírfolyam ---------- */
var FD = { meta: null, items: [], runs: [], readonly: false, busy: false, f: { topic: '', q: '', rel1: false, dis: false, ai: '', sort: 'ai' }, sel: null, days: 3, log: null };
var FD_DAYS = [1, 2, 3, 7, 14, 30];

function fdTopics(){ return (FD.meta && FD.meta.tpl && FD.meta.tpl.topics) || []; }

function nwMode(m){
  NW.mode = m;
  show('fd-root', m === 'feed'); show('nw-deep', m === 'deep'); show('rd-root', m === 'read'); show('sci-root', m === 'sci');
  ['feed', 'read', 'deep', 'sci'].forEach(function(k){ $('nw-mode-' + k).className = 'btn sm' + (m === k ? '' : ' sec'); $('nw-mode-' + k).setAttribute('aria-selected', m === k); });
  if (m === 'sci') scEnter();
}

function fdEnter(){
  if (!NW.mode) nwMode('feed'); else nwMode(NW.mode);
  return call('feedMeta').then(function(m){
    FD.meta = m; FD.readonly = !!m.readonly;
    return call('feedList').then(function(d){ FD.items = d.items; FD.runs = d.runs; });
  }).then(function(){ fdRender(); }).catch(function(e){ $('nw-err').textContent = e.message; });
}

function fdOpts(sel, list, val, fmt){
  $(sel).innerHTML = list.map(function(v){ return '<option value="' + v + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + fmt(v) + '</option>'; }).join('');
}

function fdRender(){
  var m = FD.meta, tpl = m.tpl, empty = $('fd-empty');
  if (!tpl || !tpl.has_plan) {
    show('fd-main', false); show('fd-empty', true);
    empty.innerHTML = (!tpl ? 'Még nincs aktív sablonod.' : 'Az aktív sablonhoz még nincs témakörterv.') + ' A hírfolyam a sablon témakörtervéből dolgozik. <button class="btn sm" type="button" data-nwact="gotpl">Ugrás a Kiinduló sablon oldalra</button>';
    return;
  }
  show('fd-empty', false); show('fd-main', true);
  if (!FD.sel) { FD.sel = {}; tpl.topics.forEach(function(t){ FD.sel[t.id] = !t.ki; }); }
  var dl = FD_DAYS.filter(function(d){ return d <= m.daysMax; });
  var dfmt = function(d){ return d + (d === 1 ? ' nap' : ' nap'); };
  fdOpts('fd-days', dl, FD.days, dfmt);
  fdOpts('fd-s-days', dl, m.sched.days, dfmt);
  fdOpts('fd-s-hour', [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23], m.sched.hour, function(h){ return (h < 10 ? '0' : '') + h + ':00'; });
  var wn = ['', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'];
  fdOpts('fd-s-wd', [1,2,3,4,5,6,7], m.sched.weekday, function(d){ return wn[d]; });
  $('fd-s-on').checked = !!m.sched.enabled; $('fd-s-freq').value = m.sched.freq;
  show('fd-s-wd-w', m.sched.freq === 'hetente');
  ['fd-s-on','fd-s-freq','fd-s-wd','fd-s-hour','fd-s-days','fd-s-save','fd-days','fd-collect','fd-rankall','fd-model','fd-dmodel','fd-dmin'].forEach(function(id){ $(id).disabled = FD.readonly; });
  modelSelect('fd-model', m.defaultModel); modelSelect('fd-dmodel', m.defaultReadModel);
  fdSchedInfo(); fdTopicsRender(); fdFilters(); fdResults(); fdRuns(); fdLog(); rdRender();
}

function fdSchedInfo(){
  var m = FD.meta, s = m.sched, parts = [];
  parts.push(s.enabled ? 'Az automatikus gyűjtés be van kapcsolva' + (s.last_run ? ', utoljára: ' + esc(String(s.last_run).slice(0, 16)) : ', még nem futott') + '.' : 'Az automatikus gyűjtés ki van kapcsolva.');
  var alive = false, tick = m.last_tick;
  if (tick) { var ms = Date.now() - new Date(String(tick).replace(' ', 'T')).getTime(); alive = ms < 3 * 3600e3; }
  parts.push(tick ? (alive ? 'Az időzítő működik (utolsó ellenőrzés: ' + esc(String(tick).slice(0, 16)) + ').' : '<b>Az időzítő régen nem futott</b> (utolsó ellenőrzés: ' + esc(String(tick).slice(0, 16)) + '), ezért az automatikus gyűjtés most nem megbízható.') :
    '<b>Az időzítő még nincs bekapcsolva</b> a háttérben. Ezt egyszer az üzemeltető állítja be (Apps Script, feedInstallTrigger). Addig a kézi gyűjtés működik.');
  parts.push('Az automatikus gyűjtés csak híreket gyűjt (ingyenes), az AI-válogatást mindig te indítod.');
  $('fd-s-info').innerHTML = parts.join(' ');
}

function fdTopicsRender(){
  $('fd-topics').innerHTML = (FD.readonly ? '<div class="notice xs">Egy hallgató találatait nézed, csak olvasásra.</div>' : '') + fdTopics().map(function(t){
    var all = FD.items.filter(function(x){ return x.topic_id === t.id && x.status !== 'elvetett'; }), wait = all.filter(function(x){ return !x.ai_rel; }).length;
    return '<div class="nw-topic' + (t.ki ? ' off' : '') + '" data-fdtid="' + esc(t.id) + '">' +
      '<input type="checkbox" data-fdsel="' + esc(t.id) + '"' + (FD.sel[t.id] && !t.ki ? ' checked' : '') + (t.ki || FD.readonly ? ' disabled' : '') + ' aria-label="Kijelölés: ' + esc(t.nev) + '">' +
      '<div><span class="nm">' + esc(t.nev) + '</span>' + (t.ki ? ' <span class="tag t-lo">kikapcsolva</span>' : '') +
      '<div class="xs muted">' + all.length + ' találat, ebből ' + wait + ' még nincs AI-értékelve</div></div>' +
      '<div class="row acts"><button class="btn sm sec" type="button" data-fdact="preview">Mit kap a modell?</button>' +
      (FD.readonly || t.ki ? '' : '<button class="btn sm sec" type="button" data-fdact="rankone">AI-válogatás</button><button class="btn sm sec" type="button" data-fdact="deeptop">A legjobbak elolvasása (' + fdDeepTodo(t.id).length + ')</button>') + '</div></div>';
  }).join('');
}

function fdDeepMin(){ var e = $('fd-dmin'); return e ? Number(e.value) || 3 : 3; }

function fdDeepTodo(tid){
  return FD.items.filter(function(x){ return x.topic_id === tid && x.status !== 'elvetett' && x.src === 'bing' && x.text_ok !== 'nem' && x.ai_rel >= fdDeepMin() && !x.deep_ok; }).sort(function(a, b){ return b.ai_rel - a.ai_rel || b.score - a.score; }).slice(0, 10);
}

function fdSetBusy(on, msg){
  FD.busy = on;
  $('fd-collect').disabled = on || FD.readonly; $('fd-dmodel').disabled = on || FD.readonly; $('fd-dmin').disabled = on || FD.readonly; $('fd-rankall').disabled = on || FD.readonly; $('fd-days').disabled = on || FD.readonly;
  $('fd-run-o').innerHTML = on && msg ? '<span class="spin"></span>' + msg : (msg || '');
}

function fdCollect(){
  if (FD.busy || FD.readonly) return;
  var ids = fdTopics().filter(function(t){ return FD.sel[t.id] && !t.ki; }).map(function(t){ return t.id; });
  if (!ids.length) { $('nw-err').textContent = 'Jelölj ki legalább egy bekapcsolt témakört.'; return; }
  $('nw-err').textContent = '';
  FD.days = Number($('fd-days').value) || FD.days;
  fdSetBusy(true, 'Gyűjtés folyik, ez néhány másodperc...');
  call('feedCollect', { tpl_id: FD.meta.tpl.tpl_id, days: FD.days, topic_ids: ids }).then(function(d){
    FD.log = d;
    return call('feedList').then(function(l){ FD.items = l.items; FD.runs = l.runs; });
  }).then(function(){
    fdSetBusy(false, 'Kész. ' + FD.log.totals.added + ' új találat, ' + (FD.log.ms / 1000).toFixed(1) + ' mp.');
  }).catch(function(e){ fdSetBusy(false, ''); $('nw-err').textContent = e.message; })
  .then(function(){ fdTopicsRender(); fdFilters(); fdResults(); fdRuns(); fdLog(); });
}

function fdReportTable(rows){
  return '<table class="nw-rep"><thead><tr><th>Témakör</th><th class="n">Lekérdezés</th><th class="n">Letöltött</th><th class="n">Új</th><th class="n">Már ismert</th><th class="n">Kizárt vagy időn kívüli</th><th class="n">Kerethatár miatt kimaradt</th><th>Hiba</th></tr></thead><tbody>' +
    rows.map(function(r){
      return '<tr><td>' + esc(r.nev) + '</td><td class="n">' + r.q + '</td><td class="n">' + r.f + '</td><td class="n"><b>' + r.a + '</b></td><td class="n">' + r.d + '</td><td class="n">' + r.x + '</td><td class="n">' + (r.c || 0) + '</td>' +
        '<td class="small">' + (r.e && r.e.length ? esc(r.e.join('; ')) : '<span class="muted">nincs</span>') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function fdLog(){
  var d = FD.log;
  if (!d) { $('fd-log').innerHTML = ''; return; }
  $('fd-log').innerHTML = '<h3 style="margin:0 0 6px">A gyűjtés jelentése</h3>' + fdReportTable(d.topics.map(function(r){
    return { nev: r.nev, q: r.queries, f: r.fetched, a: r.added, d: r.dup, x: r.excluded + r.outside, c: r.capped, e: r.errors };
  })) + (d.relaxed ? '<div class="xs muted" style="margin-top:4px">' + d.relaxed + ' kifejezést rövidítve kellett újrapróbálni, mert a teljes változat kevés találatot adott.</div>' : '');
}

function fdRuns(){
  var runs = FD.runs || [];
  $('fd-runs').innerHTML = runs.length ? runs.map(function(r){
    return '<details style="margin:6px 0"><summary>' + esc(String(r.started_at).slice(0, 16)) + ' · ' + (r.trigger === 'auto' ? 'automatikus' : 'kézi') + ' · ' + r.days + ' nap · <b>' + r.added + ' új</b> / ' + r.fetched + ' letöltött' +
      (r.errors ? ' · <span style="color:#a33">' + r.errors + ' hiba</span>' : '') + '</summary>' + (r.note ? '<div class="xs muted">' + esc(r.note) + '</div>' : '') +
      (r.detail && r.detail.length ? fdReportTable(r.detail) : '') + '</details>';
  }).join('') : '<p class="small muted">Még nem volt gyűjtés ezzel a sablonnal.</p>';
}

function fdFilters(){
  var f = FD.f;
  $('fd-filters').innerHTML =
    '<div><label class="f" for="fd-f-topic">Témakör</label><select id="fd-f-topic"><option value="">Mind</option>' +
    fdTopics().map(function(t){ return '<option value="' + esc(t.id) + '"' + (f.topic === t.id ? ' selected' : '') + '>' + esc(t.nev) + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f" for="fd-f-ai">AI-értékelés</label><select id="fd-f-ai"><option value="">Mind</option><option value="rated"' + (f.ai === 'rated' ? ' selected' : '') + '>Csak értékelt</option><option value="unrated"' + (f.ai === 'unrated' ? ' selected' : '') + '>Még nem értékelt</option></select></div>' +
    '<div><label class="f" for="fd-f-sort">Rendezés</label><select id="fd-f-sort"><option value="ai"' + (f.sort === 'ai' ? ' selected' : '') + '>AI-relevancia, majd dátum</option><option value="date"' + (f.sort === 'date' ? ' selected' : '') + '>Dátum</option><option value="score"' + (f.sort === 'score' ? ' selected' : '') + '>Kulcsszó-pontszám</option></select></div>' +
    '<div style="flex:1;min-width:180px"><label class="f" for="fd-f-q">Keresés a címekben</label><input type="text" id="fd-f-q" value="' + esc(f.q) + '"></div>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="fd-f-rel1"' + (f.rel1 ? ' checked' : '') + '> Az 1-es relevanciájúakat is</label>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="fd-f-dis"' + (f.dis ? ' checked' : '') + '> Az elvetetteket is</label>' +
    '<button class="btn sm sec" type="button" data-fdact="csv">Letöltés CSV-ben</button>';
}

function fdVisible(){
  var f = FD.f, q = f.q.trim().toLowerCase(), hiddenRel = 0, disc = 0;
  var list = FD.items.filter(function(x){
    if (f.topic && x.topic_id !== f.topic) return false;
    if (q && (x.title + ' ' + x.ai_title_hu + ' ' + x.deep_summary + ' ' + x.source_name).toLowerCase().indexOf(q) < 0) return false;
    if (f.ai === 'rated' && !x.ai_rel) return false;
    if (f.ai === 'unrated' && x.ai_rel) return false;
    if (x.status === 'elvetett' && !f.dis) { disc++; return false; }
    if (x.ai_rel === 1 && !f.rel1) { hiddenRel++; return false; }
    return true;
  });
  var byDate = function(a, b){ return a.published < b.published ? 1 : (a.published > b.published ? -1 : 0); };
  list.sort(function(a, b){
    if (f.sort === 'date') return byDate(a, b);
    if (f.sort === 'score') return b.score - a.score || byDate(a, b);
    return b.ai_rel - a.ai_rel || b.score - a.score || byDate(a, b);
  });
  return { list: list, hiddenRel: hiddenRel, disc: disc };
}

function fdItemHtml(x){
  var link = /^https?:\/\//i.test(x.url) ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>' : esc(x.title);
  return '<div class="fd-item r' + (x.ai_rel || 0) + (x.status === 'elvetett' ? ' dis' : '') + '" data-fdnid="' + esc(x.feed_id) + '">' +
    '<div class="ttl">' + link + '</div>' +
    (x.ai_title_hu ? '<div class="small" style="font-style:italic">' + esc(x.ai_title_hu) + '</div>' : '') +
    '<div class="xs muted meta">' + esc(x.source_name || x.domain || 'ismeretlen kiadó') + ' · ' + esc(huDate(x.published)) + ' · ' + esc(x.topic_name) + ' · ' + esc(x.lang) + ' · ' + (x.src === 'bing' ? 'Bing' : 'Google') + ' · kulcsszó-pont ' + x.score +
    (x.ai_rel ? ' · ' + sigDots(x.ai_rel) + ' AI-relevancia ' + x.ai_rel + '/5' : ' · <span class="tag t-mid">még nincs AI-értékelve</span>') + (x.status === 'elvetett' ? ' · <span class="tag t-lo">elvetve</span>' : '') + '</div>' +
    (x.deep_ok === 'igen' ? '<div class="small" style="margin-top:4px"><b>Összefoglaló</b> (az eredeti cikk alapján' + (x.deep_fulltext ? '' : ', a teljes szöveg nem volt letölthető') + '): ' + esc(x.deep_summary) +
      (/^https?:\/\//i.test(x.deep_url) ? ' <a href="' + esc(x.deep_url) + '" target="_blank" rel="noopener noreferrer">Eredeti cikk</a>' : '') + '</div>' : '') +
    (x.deep_ok === 'nem' ? '<div class="xs muted">Elolvasás: a modell nem tudott összefoglalót adni a cikkről.</div>' : '') +
    (x.text_ok === 'nem' && x.deep_ok !== 'igen' ? '<div class="xs muted">A cikk szövege nem olvasható be (' + esc(x.text_note || 'ismeretlen ok') + ').</div>' : '') +
    (x.snippet && x.deep_ok !== 'igen' ? '<div class="xs muted">Kivonat: ' + esc(x.snippet) + '</div>' : '') +
    (x.ai_why ? '<div class="small"><b>Miért fontos:</b> ' + esc(x.ai_why) + '</div>' : '') +
    (x.ai_reason ? '<div class="xs muted">' + (x.deep_ok === 'igen' ? 'Relevancia indoka (elolvasott cikk): ' : 'AI indoka (csak a cím alapján): ') + esc(x.ai_reason) + '</div>' : '') +
    (FD.readonly ? '' : '<div style="margin-top:4px">' + fdItemButtons(x) + '<button class="btn sm sec" type="button" data-fdact="' + (x.status === 'elvetett' ? 'restore' : 'discard') + '">' + (x.status === 'elvetett' ? 'Visszavétel' : 'Elvetés') + '</button></div>') + '</div>';
}

function fdItemButtons(x){
  if (x.deep_ok === 'igen') return '';
  var b = '';
  if (x.src === 'bing') b += '<button class="btn sm sec" type="button" data-fdact="deep">' + (x.deep_ok === 'nem' || x.text_ok === 'nem' ? 'Elolvasás újra' : 'Elolvasás és összefoglalás') + '</button> <button class="btn sm sec" type="button" data-fdact="deeppv" data-mode="text">Mit kap a modell?</button> ';
  if (x.src !== 'bing' || x.text_ok === 'nem') b += '<button class="btn sm sec" type="button" data-fdact="deepweb">Mélyolvasás webkereséssel (drágább)</button> <button class="btn sm sec" type="button" data-fdact="deeppv" data-mode="web">Mit kap a modell?</button> ';
  return b;
}

function fdResults(){
  var v = fdVisible();
  if (!FD.items.length) { $('fd-count').textContent = ''; $('fd-res').innerHTML = '<p class="small muted">Még nincs találat. Indítsd el a gyűjtést.</p>'; return; }
  var cap = 200;
  $('fd-count').textContent = v.list.length + ' találat látszik' + (v.list.length > cap ? ' (az első ' + cap + ' jelenik meg, szűkíts vagy tölts le CSV-t)' : '') +
    (v.hiddenRel ? ', ' + v.hiddenRel + ' rejtett az 1-es relevancia miatt' : '') + (v.disc ? ', ' + v.disc + ' elvetett' : '') + '.';
  $('fd-res').innerHTML = v.list.slice(0, cap).map(fdItemHtml).join('') || '<p class="small muted">A szűrés szerint nincs találat.</p>';
}

function fdCsv(){
  var list = fdVisible().list;
  var cols = [['Témakör', 'topic_name'], ['Cím', 'title'], ['Link', 'url'], ['Kiadó', 'source_name'], ['Megjelenés', 'published'], ['Magyar cím', 'ai_title_hu'], ['Nyelv', 'lang'], ['Kulcsszó-pont', 'score'], ['AI-relevancia', 'ai_rel'], ['Összefoglaló (eredeti cikk)', 'deep_summary'], ['Eredeti cikk linkje', 'deep_url'], ['Miért fontos', 'ai_why'], ['AI indoka', 'ai_reason']];
  var q = function(v){ v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  var csv = '﻿' + cols.map(function(c){ return q(c[0]); }).join(';') + '\r\n' + list.map(function(x){ return cols.map(function(c){ return q(x[c[1]]); }).join(';'); }).join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'hirfolyam.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}

function fdPreview(topicId){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  call('feedPreview', { tpl_id: FD.meta.tpl.tpl_id, topic_id: topicId, limit: 40 }).then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? (AI-válogatás) · ' + d.topic.nev;
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">Pontosan ez a szöveg megy a modellnek. Nem keres a weben, csak a felsorolt címeket értékeli. Most ' + d.candidates + ' találat kerülne beküldésre (' + d.waiting + ' vár értékelésre; egy körben legfeljebb 40). A prompt részei: ' +
      d.parts.map(function(x){ return esc(x.label) + (x.locked ? ' (zárolt)' : ''); }).join(', ') + '. ' + (isAdmin() ? 'A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      '<label class="f">Rendszerüzenet</label><textarea class="pt" readonly rows="12">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet</label><textarea class="pt" readonly rows="14">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

/** A kijelölt témakörök AI-válogatása egymás után; témakörönként addig ismétel, amíg van értékelésre váró (legfeljebb 3 kör). */
function fdRank(ids){
  if (FD.busy || FD.readonly) return;
  if (!ids.length) { $('nw-err').textContent = 'Jelölj ki legalább egy bekapcsolt témakört.'; return; }
  $('nw-err').textContent = ''; $('fd-ai-o').textContent = '';
  var model = $('fd-model').value, cost = 0, rated = 0, errs = [], seq = Promise.resolve(), n = 0;
  fdSetBusy(true, '');
  ids.forEach(function(id){
    var t = fdTopics().filter(function(x){ return x.id === id; })[0];
    var step = function(round){
      $('fd-ai-o').innerHTML = '<span class="spin"></span>' + esc(t.nev) + ' értékelése...';
      return call('feedRank', { tpl_id: FD.meta.tpl.tpl_id, topic_id: id, limit: 40, model: model }).then(function(d){
        cost += Number(d.cost_usd || 0); rated += d.ranked;
        d.items.forEach(function(it){ FD.items.forEach(function(x){ if (x.feed_id === it.feed_id) { x.ai_rel = it.ai_rel; x.ai_reason = it.ai_reason; x.ai_why = it.ai_why; x.ai_title_hu = it.ai_title_hu; } }); });
        fdResults(); fdTopicsRender();
        if (d.remaining > 0 && d.ranked > 0 && round < 3) return step(round + 1);
      });
    };
    seq = seq.then(function(){ n++; return step(1); }).catch(function(e){ errs.push(t.nev + ': ' + e.message); });
  });
  seq.then(function(){
    fdSetBusy(false, '');
    $('fd-ai-o').textContent = rated + ' találat értékelve, ' + cost.toFixed(3) + ' USD.';
    if (errs.length) $('nw-err').textContent = errs.join(' | ');
    fdTopicsRender(); fdResults();
  });
}

/** Elolvasás: a megadott találatok egymás után. Bing-találatnál előbb ingyen beolvassa a cikkszöveget (szerver), majd az AI összefoglalja (a hallgató kulcsával). mode 'web': drágább, webkeresésen alapuló mélyolvasás. */
function fdDeep(ids, mode){
  if (FD.busy || FD.readonly || !ids.length) return;
  $('nw-err').textContent = ''; $('fd-deep-o').textContent = '';
  var web = mode === 'web', model = web ? FD.meta.defaultDeepModel : $('fd-dmodel').value, cost = 0, ok = 0, miss = 0, unread = 0, errs = [], seq = Promise.resolve(), n = 0;
  fdSetBusy(true, '');
  var upd = function(it){ FD.items = FD.items.map(function(x){ return x.feed_id === it.feed_id ? it : x; }); fdResults(); fdTopicsRender(); rdRender(); };
  ids.forEach(function(id){
    seq = seq.then(function(){
      n++; $('fd-deep-o').innerHTML = '<span class="spin"></span>' + n + '/' + ids.length + '. cikk' + (web ? ' (webkereséssel, akár 1-2 perc)' : '') + '...';
      var item = FD.items.filter(function(x){ return x.feed_id === id; })[0];
      var pre = Promise.resolve(true);
      if (!web && item && item.text_ok !== 'igen') {
        pre = call('feedRead', { feed_ids: [id] }).then(function(r){ r.items.forEach(upd); return r.results[0] && r.results[0].ok; });
      }
      return pre.then(function(readable){
        if (!readable) { unread++; return; }
        return call('feedDeep', { feed_id: id, model: model, mode: web ? 'web' : 'text' }).then(function(d){
          cost += Number(d.cost_usd || 0); if (d.found) ok++; else miss++;
          upd(d.item);
        });
      }).catch(function(e){ errs.push(e.message); });
    });
  });
  seq.then(function(){
    fdSetBusy(false, '');
    $('fd-deep-o').textContent = ok + ' cikk elolvasva' + (miss ? ', ' + miss + ' nem összegezhető' : '') + (unread ? ', ' + unread + ' nem olvasható be' : '') + ', ' + cost.toFixed(3) + ' USD' + (ok + miss ? ' (átlag ' + (cost / (ok + miss)).toFixed(3) + ' USD cikkenként)' : '') + '.';
    if (errs.length) $('nw-err').textContent = errs.slice(0, 3).join(' | ');
    fdTopicsRender(); fdResults(); rdRender();
  });
}

function fdDeepPreview(fid, mode){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  call('feedDeepPreview', { feed_id: fid, mode: mode === 'web' ? 'web' : 'text' }).then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? (' + (d.mode === 'web' ? 'mélyolvasás webkereséssel' : 'elolvasás') + ') · ' + d.title;
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">' + (d.mode === 'web' ?
      'Pontosan ez a szöveg megy a modellnek. A modell webkereséssel (legfeljebb 3) és oldalletöltéssel (legfeljebb 2) keresi meg és olvassa el az eredeti cikket, ezért ez a drágább változat.' :
      'Pontosan ez a szöveg megy a modellnek. A cikk szövegét a rendszer előbb ingyen letölti, a modell csak ezt a szöveget kapja, webeszköz nélkül.' + (d.text_ready ? '' : ' A cikk szövege még nincs beolvasva, ezért a szöveg helyén most egy jelzés áll.')) +
      ' A prompt részei: ' + d.parts.map(function(x){ return esc(x.label) + (x.locked ? ' (zárolt)' : ''); }).join(', ') + '. ' + (isAdmin() ? 'A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      '<label class="f">Rendszerüzenet</label><textarea class="pt" readonly rows="10">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet</label><textarea class="pt" readonly rows="16">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

/* ---- Elolvasott cikkek nézet ---- */
var RD = { f: { topic: '', q: '', sort: 'rel' } };

function rdList(){
  var f = RD.f, q = f.q.trim().toLowerCase();
  var list = FD.items.filter(function(x){
    if (x.deep_ok !== 'igen') return false;
    if (f.topic && x.topic_id !== f.topic) return false;
    if (q && (x.title + ' ' + x.ai_title_hu + ' ' + x.deep_summary + ' ' + x.ai_why + ' ' + x.source_name).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  list.sort(function(a, b){
    var byDate = a.published < b.published ? 1 : (a.published > b.published ? -1 : 0);
    return f.sort === 'date' ? byDate : (b.ai_rel - a.ai_rel || byDate);
  });
  return list;
}

function rdRender(){
  if (!FD.meta) return;
  var f = RD.f, all = FD.items.filter(function(x){ return x.deep_ok === 'igen'; }).length;
  $('rd-filters').innerHTML =
    '<div><label class="f" for="rd-f-topic">Témakör</label><select id="rd-f-topic"><option value="">Mind</option>' + fdTopics().map(function(t){ return '<option value="' + esc(t.id) + '"' + (f.topic === t.id ? ' selected' : '') + '>' + esc(t.nev) + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f" for="rd-f-sort">Rendezés</label><select id="rd-f-sort"><option value="rel"' + (f.sort === 'rel' ? ' selected' : '') + '>Relevancia, majd dátum</option><option value="date"' + (f.sort === 'date' ? ' selected' : '') + '>Dátum</option></select></div>' +
    '<div style="flex:1;min-width:180px"><label class="f" for="rd-f-q">Keresés a cikkekben</label><input type="text" id="rd-f-q" value="' + esc(f.q) + '"></div>' +
    '<button class="btn sm sec" type="button" data-fdact="rdcsv">Letöltés CSV-ben</button>';
  var list = rdList();
  $('rd-count').textContent = all ? list.length + ' elolvasott cikk látszik (összesen ' + all + ').' : '';
  $('rd-res').innerHTML = !all ? '<p class="small muted">Még nincs elolvasott cikk. A Napi hírfolyam nézetben használd az „Elolvasás és összefoglalás” gombot egy találatnál, vagy a témakör „A legjobbak elolvasása” gombját.</p>' :
    (list.map(function(x){
      return '<div class="fd-item r' + x.ai_rel + '" data-fdnid="' + esc(x.feed_id) + '"><div class="ttl">' + esc(x.ai_title_hu || x.title) + '</div>' +
        (x.ai_title_hu ? '<div class="xs muted">Eredeti cím: ' + esc(x.title) + '</div>' : '') +
        '<div class="xs muted meta">' + esc(x.source_name || x.domain) + ' · ' + esc(huDate(x.published)) + ' · ' + esc(x.topic_name) + ' · ' + sigDots(x.ai_rel) + ' relevancia ' + x.ai_rel + '/5' + (x.deep_fulltext ? '' : ' · a teljes szöveg nem volt elérhető') + '</div>' +
        '<div class="small">' + esc(x.deep_summary) + '</div>' +
        (x.ai_why ? '<div class="small" style="margin-top:4px"><b>Miért fontos:</b> ' + esc(x.ai_why) + '</div>' : '') +
        (x.ai_reason ? '<div class="xs muted" style="margin-top:3px">Relevancia indoka: ' + esc(x.ai_reason) + '</div>' : '') +
        (/^https?:\/\//i.test(x.deep_url) ? '<div style="margin-top:4px"><a href="' + esc(x.deep_url) + '" target="_blank" rel="noopener noreferrer">Eredeti cikk megnyitása</a></div>' : '') + '</div>';
    }).join('') || '<p class="small muted">A szűrés szerint nincs találat.</p>');
}

function rdCsv(){
  var list = rdList();
  var cols = [['Témakör', 'topic_name'], ['Magyar cím', 'ai_title_hu'], ['Eredeti cím', 'title'], ['Kiadó', 'source_name'], ['Megjelenés', 'published'], ['Relevancia', 'ai_rel'], ['Összefoglaló', 'deep_summary'], ['Miért fontos', 'ai_why'], ['Relevancia indoka', 'ai_reason'], ['Eredeti cikk linkje', 'deep_url']];
  var q = function(v){ v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  var csv = '﻿' + cols.map(function(c){ return q(c[0]); }).join(';') + '\r\n' + list.map(function(x){ return cols.map(function(c){ return q(x[c[1]]); }).join(';'); }).join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'elolvasott_cikkek.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}

function fdSet(id, status){
  $('nw-err').textContent = '';
  call('feedSet', { feed_id: id, status: status }).then(function(){
    FD.items.forEach(function(x){ if (x.feed_id === id) x.status = status; });
    fdResults(); fdTopicsRender();
  }).catch(function(e){ $('nw-err').textContent = e.message; });
}

function fdSaveSched(){
  $('nw-err').textContent = '';
  call('feedSchedSet', { enabled: $('fd-s-on').checked, freq: $('fd-s-freq').value, weekday: Number($('fd-s-wd').value), hour: Number($('fd-s-hour').value), days: Number($('fd-s-days').value) }).then(function(d){
    FD.meta.sched = d.sched; fdSchedInfo(); $('fd-run-o').textContent = 'Az ütemezés mentve.';
  }).catch(function(e){ $('nw-err').textContent = e.message; });
}

$('t-news').addEventListener('click', function(ev){
  var md = ev.target.closest('[data-nwmode]');
  if (md) { nwMode(md.getAttribute('data-nwmode')); return; }
  var sel = ev.target.closest('[data-fdsel]');
  if (sel) { FD.sel[sel.getAttribute('data-fdsel')] = sel.checked; return; }
  var b = ev.target.closest('[data-fdact]');
  if (!b) return;
  var act = b.getAttribute('data-fdact'), top = b.closest('[data-fdtid]'), it = b.closest('[data-fdnid]');
  if (act === 'csv') return fdCsv();
  if (act === 'preview' && top) return fdPreview(top.getAttribute('data-fdtid'));
  if (FD.busy) return;
  if (act === 'collect') return fdCollect();
  if (act === 'sched') return fdSaveSched();
  if (act === 'rankall') return fdRank(fdTopics().filter(function(t){ return FD.sel[t.id] && !t.ki; }).map(function(t){ return t.id; }));
  if (act === 'deeptop' && top) return fdDeep(fdDeepTodo(top.getAttribute('data-fdtid')).map(function(x){ return x.feed_id; }));
  if (act === 'rdcsv') return rdCsv();
  if (act === 'deeppv' && it) return fdDeepPreview(it.getAttribute('data-fdnid'), b.getAttribute('data-mode'));
  if (act === 'deep' && it) return fdDeep([it.getAttribute('data-fdnid')], 'text');
  if (act === 'deepweb' && it) { if (window.confirm('A webkeresésen alapuló mélyolvasás drágább (becsléssel néhány cent találatonként, a pontos költség a futás után látszik). Folytatod?')) fdDeep([it.getAttribute('data-fdnid')], 'web'); return; }
  if (act === 'rankone' && top) return fdRank([top.getAttribute('data-fdtid')]);
  if (act === 'discard' && it) return fdSet(it.getAttribute('data-fdnid'), 'elvetett');
  if (act === 'restore' && it) return fdSet(it.getAttribute('data-fdnid'), 'aktiv');
});
$('t-news').addEventListener('input', function(ev){
  if (ev.target.id === 'fd-f-q') { FD.f.q = ev.target.value; fdResults(); }
  if (ev.target.id === 'rd-f-q') { RD.f.q = ev.target.value; var pos = ev.target.selectionStart; rdRender(); var np = $('rd-f-q'); np.focus(); try { np.setSelectionRange(pos, pos); } catch (e) {} }
});
$('t-news').addEventListener('change', function(ev){
  var id = ev.target.id;
  if (id === 'fd-f-topic') { FD.f.topic = ev.target.value; fdResults(); }
  else if (id === 'fd-f-ai') { FD.f.ai = ev.target.value; fdResults(); }
  else if (id === 'fd-f-sort') { FD.f.sort = ev.target.value; fdResults(); }
  else if (id === 'fd-f-rel1') { FD.f.rel1 = ev.target.checked; fdResults(); }
  else if (id === 'fd-f-dis') { FD.f.dis = ev.target.checked; fdResults(); }
  else if (id === 'fd-dmin') { fdTopicsRender(); }
  else if (id === 'rd-f-topic') { RD.f.topic = ev.target.value; rdRender(); }
  else if (id === 'rd-f-sort') { RD.f.sort = ev.target.value; rdRender(); }
  else if (id === 'fd-days') { FD.days = Number(ev.target.value) || FD.days; }
  else if (id === 'fd-s-freq') { show('fd-s-wd-w', ev.target.value === 'hetente'); }
});
