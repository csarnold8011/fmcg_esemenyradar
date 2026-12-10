/* ---------- 2.0: Hírek és szakmai források ---------- */
var NW = { meta: null, items: [], runs: [], readonly: false, busy: false, stop: false, days: null, sel: null, f: { topic: '', q: '', rel1: false, dis: false }, log: [] };

function nwEnter(){
  $('nw-err').textContent = '';
  return call('newsMeta').then(function(m){
    NW.meta = m; NW.readonly = !!m.readonly;
    if (NW.days === null) NW.days = m.daysDefault;
    return call('newsList').then(function(d){ NW.items = d.items; NW.runs = d.runs; });
  }).then(function(){ nwRender(); return fdEnter(); }).catch(function(e){ $('nw-err').textContent = e.message; });
}

function nwTopics(){ return (NW.meta && NW.meta.tpl && NW.meta.tpl.topics) || []; }
function nwTopic(id){ return nwTopics().filter(function(t){ return t.id === id; })[0]; }
function nwTypeName(id){ var t = ((NW.meta && NW.meta.sourceTypes) || []).filter(function(x){ return x.id === id; })[0]; return t ? t.name : ''; }

function nwRender(){
  var m = NW.meta, tpl = m.tpl, empty = $('nw-empty');
  $('nw-active').innerHTML = tpl ? 'Aktív sablon: <b>' + esc(tpl.name) + '</b>' + (tpl.has_plan ? ' · ' + tpl.topics.filter(function(t){ return !t.ki; }).length + ' bekapcsolt témakör' : '') : '';
  if (!tpl || !tpl.has_plan) {
    show('nw-main', false); show('nw-empty', true);
    empty.innerHTML = (!tpl ? 'Még nincs aktív sablonod.' : 'Az aktív sablonhoz még nincs témakörterv.') +
      ' A gyűjtés a sablon témakörtervéből dolgozik. <button class="btn sm" type="button" data-nwact="gotpl">Ugrás a Kiinduló sablon oldalra</button>';
    return;
  }
  show('nw-empty', false); show('nw-main', true);
  if (!NW.sel) { NW.sel = {}; tpl.topics.forEach(function(t){ NW.sel[t.id] = !t.ki; }); }
  $('nw-days').value = NW.days; $('nw-days').max = m.daysMax; $('nw-days').disabled = NW.readonly;
  $('nw-days-h').textContent = 'Legfeljebb ' + m.daysMax + ' nap. Az időablakon kívül megjelent anyagot a rendszer elveti; a megjelenési dátum nélküli találat külön jelölve bekerül.';
  modelSelect('nw-model', m.defaultModel);
  $('nw-topics').innerHTML = (NW.readonly ? '<div class="notice xs">Egy hallgató találatait nézed, csak olvasásra.</div>' : '') + tpl.topics.map(nwTopicHtml).join('');
  $('nw-runall').disabled = NW.readonly;
  nwFilters(); nwResults(); nwRuns();
}

function nwTopicHtml(t){
  var n = NW.items.filter(function(x){ return x.topic_id === t.id && x.status !== 'elvetett'; }).length;
  return '<div class="nw-topic' + (t.ki ? ' off' : '') + '" data-nwtid="' + esc(t.id) + '">' +
    '<input type="checkbox" data-nwsel="' + esc(t.id) + '"' + (NW.sel[t.id] && !t.ki ? ' checked' : '') + (t.ki || NW.readonly ? ' disabled' : '') + ' aria-label="Kijelölés: ' + esc(t.nev) + '">' +
    '<div><span class="nm">' + esc(t.nev) + '</span> <span class="tag ' + (t.tempo === 'lassu' ? 't-lo' : 't-mid') + '">' + (t.tempo === 'lassu' ? 'lassú' : 'gyors') + '</span>' +
    (t.ki ? ' <span class="tag t-lo">kikapcsolva</span>' : '') +
    '<div class="xs muted">' + t.forrasszam + ' forrás' + (t.hivasok > 1 ? ', ' + t.hivasok + ' hívásban' : '') + ' · eddig ' + n + ' találat</div></div>' +
    '<div class="row acts"><button class="btn sm sec" type="button" data-nwact="preview">Mit kap a modell?</button>' +
    (NW.readonly || t.ki ? '' : '<button class="btn sm" type="button" data-nwact="runone">Gyűjtés</button>') + '</div></div>';
}

function nwSetBusy(on, msg){
  NW.busy = on;
  $('nw-days').disabled = on || NW.readonly; $('nw-model').disabled = on || NW.readonly; $('nw-runall').disabled = on || NW.readonly;
  show('nw-stop', on);
  if (on) $('nw-stop').disabled = false;
  refreshTopicCounts();
  $('nw-run-o').innerHTML = on ? '<span class="spin"></span>' + (msg || '') : (msg || '');
}

function nwRunTopics(ids){
  if (NW.busy || NW.readonly) return;
  var days = Math.round(Number($('nw-days').value));
  if (!(days >= 1)) { $('nw-err').textContent = 'Az időablak legalább 1 nap.'; return; }
  if (days > NW.meta.daysMax) days = NW.meta.daysMax;
  NW.days = days; $('nw-days').value = days;
  var model = $('nw-model').value, steps = [];
  ids.forEach(function(id){ var t = nwTopic(id); if (t && !t.ki) for (var p = 1; p <= t.hivasok; p++) steps.push({ t: t, part: p }); });
  if (!steps.length) { $('nw-err').textContent = 'Jelölj ki legalább egy bekapcsolt témakört.'; return; }
  $('nw-err').textContent = ''; NW.stop = false; NW.log = [];
  nwSetBusy(true, 'Indul...');
  var t0 = Date.now(), seq = Promise.resolve(), done = 0;
  steps.forEach(function(st){
    seq = seq.then(function(){
      if (NW.stop) return;
      var label = st.t.nev + (st.t.hivasok > 1 ? ' (' + st.part + '/' + st.t.hivasok + '. hívás)' : '');
      nwSetBusy(true, (done + 1) + '/' + steps.length + ': ' + esc(label) + '. Hívásonként általában 1-2 perc, ne zárd be az oldalt.');
      return call('newsGather', { tpl_id: NW.meta.tpl.tpl_id, topic_id: st.t.id, days: days, part: st.part, model: model }).then(function(d){
        NW.log.push({ ok: true, label: label, d: d });
        d.added.forEach(function(x){ NW.items.unshift(x); });
      }).catch(function(e){
        NW.log.push({ ok: false, label: label, err: e.message });
      }).then(function(){ done++; nwLog(); nwFilters(); nwResults(); refreshTopicCounts(); });
    });
  });
  seq.then(function(){ return call('newsList').then(function(d){ NW.items = d.items; NW.runs = d.runs; }); }).catch(function(){}).then(function(){
    var cost = NW.log.reduce(function(s, x){ return s + (x.ok ? Number(x.d.cost_usd || 0) : 0); }, 0);
    var added = NW.log.reduce(function(s, x){ return s + (x.ok ? x.d.added.length : 0); }, 0);
    nwSetBusy(false, (NW.stop ? 'Leállítva. ' : 'Kész. ') + added + ' új találat, ' + Math.round((Date.now() - t0) / 1000) + ' mp, ' + cost.toFixed(3) + ' USD.');
    nwLog(); nwFilters(); nwResults(); nwRuns(); refreshTopicCounts();
  });
}

function refreshTopicCounts(){
  $('nw-topics').innerHTML = (NW.readonly ? '<div class="notice xs">Egy hallgató találatait nézed, csak olvasásra.</div>' : '') + nwTopics().map(nwTopicHtml).join('');
  if (NW.busy) Array.prototype.forEach.call($('nw-topics').querySelectorAll('[data-nwact="runone"],[data-nwsel]'), function(b){ b.disabled = true; });
}

/** A futás jelentése: témakörönként és hívásonként, az elvetett címekkel. */
function nwReportTable(rows){
  return '<table class="nw-rep"><thead><tr><th>Témakör</th><th class="n">Jelölt</th><th class="n">Bekerült</th><th class="n">Ebből rejtett</th><th class="n">Elvetve</th><th>Elvetett jelöltek és az ok</th></tr></thead><tbody>' +
    rows.map(function(r){
      var dr = r.dropped || [];
      return '<tr><td>' + esc(r.label) + (r.comment ? '<div class="xs muted">' + esc(r.comment) + '</div>' : '') + (r.note ? '<div class="xs muted">' + esc(r.note) + '</div>' : '') + '</td>' +
        '<td class="n">' + r.candidates + '</td><td class="n">' + r.added + '</td><td class="n">' + r.hidden + '</td><td class="n">' + dr.length + '</td>' +
        '<td>' + (dr.length ? '<details><summary class="small">Megnézem (' + dr.length + ')</summary><ul class="nw-drop small">' + dr.map(function(x){
          return '<li>' + esc(x.cim) + ' <span class="muted">(' + esc(x.ok) + ')</span></li>'; }).join('') + '</ul></details>' : '<span class="muted">nincs</span>') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function nwLog(){
  if (!NW.log.length) { $('nw-log').innerHTML = ''; return; }
  var ok = NW.log.filter(function(x){ return x.ok; }), bad = NW.log.filter(function(x){ return !x.ok; });
  var h = '';
  if (ok.length) h += '<h3 style="margin:0 0 6px">A futás jelentése</h3>' + nwReportTable(ok.map(function(x){
    var d = x.d; return { label: x.label, candidates: d.candidates, added: d.added.length, hidden: d.hidden, dropped: d.dropped, comment: d.comment, note: d.raw ? 'A válasz nem volt feldolgozható.' : '' };
  }));
  if (bad.length) h += '<div class="err" style="margin-top:8px">' + bad.map(function(x){ return esc(x.label) + ': ' + esc(x.err); }).join('<br>') + '</div>';
  $('nw-log').innerHTML = h;
}

function nwRuns(){
  var runs = NW.runs || [];
  $('nw-runs').innerHTML = runs.length ? nwReportTable(runs.map(function(r){
    return { label: r.topic_name + ' · ' + String(r.started_at).slice(0, 16) + ' · ' + r.days + ' nap' + (r.part > 1 ? ' · ' + r.part + '. hívás' : '') + ' · ' + Number(r.cost_usd).toFixed(3) + ' USD',
      candidates: r.candidates, added: r.added, hidden: r.hidden, dropped: r.dropped, comment: '', note: r.note };
  })) : '<p class="small muted">Még nem volt gyűjtés ezzel a sablonnal.</p>';
}

function nwFilters(){
  var f = NW.f;
  $('nw-filters').innerHTML =
    '<div><label class="f" for="nw-f-topic">Témakör</label><select id="nw-f-topic"><option value="">Mind</option>' +
    nwTopics().map(function(t){ return '<option value="' + esc(t.id) + '"' + (f.topic === t.id ? ' selected' : '') + '>' + esc(t.nev) + '</option>'; }).join('') + '</select></div>' +
    '<div style="flex:1;min-width:200px"><label class="f" for="nw-f-q">Keresés a találatokban</label><input type="text" id="nw-f-q" value="' + esc(f.q) + '"></div>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="nw-f-rel1"' + (f.rel1 ? ' checked' : '') + '> Az 1-es relevanciájúakat is</label>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="nw-f-dis"' + (f.dis ? ' checked' : '') + '> Az elvetetteket is</label>' +
    '<button class="btn sm sec" type="button" data-nwact="csv">Letöltés CSV-ben</button>';
}

function nwVisible(){
  var f = NW.f, q = f.q.trim().toLowerCase();
  var base = NW.items.filter(function(x){
    if (f.topic && x.topic_id !== f.topic) return false;
    if (q && (x.title + ' ' + x.summary + ' ' + x.why + ' ' + x.source_name).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  var hiddenRel = 0, disc = 0;
  var list = base.filter(function(x){
    if (x.status === 'elvetett' && !f.dis) { disc++; return false; }
    if (x.relevance <= 1 && !f.rel1) { hiddenRel++; return false; }
    return true;
  });
  return { list: list, hiddenRel: hiddenRel, disc: disc };
}

function nwItemHtml(x){
  var link = /^https?:\/\//i.test(x.url) ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>' : esc(x.title);
  var extras = (x.extra_sources || []).filter(function(e){ return /^https?:\/\//i.test(e.url); }).map(function(e){
    return '<a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">' + esc(e.title) + '</a>'; }).join(' · ');
  return '<div class="nw-item r' + x.relevance + (x.status === 'elvetett' ? ' dis' : '') + '" data-nwnid="' + esc(x.news_id) + '">' +
    '<div class="ttl">' + link + '</div>' +
    '<div class="xs muted meta">' + esc(x.source_name || 'ismeretlen kiadó') + ' · ' + (x.date_uncertain ? '<span class="tag t-mid">dátum bizonytalan</span>' : esc(huDate(x.published))) +
    (x.source_type ? ' · ' + esc(nwTypeName(x.source_type)) : '') + (x.lang ? ' · ' + esc(x.lang) : '') + ' · ' + sigDots(x.relevance) + ' relevancia ' + x.relevance + '/5' +
    (x.fulltext_ok ? ' · teljes szöveg elolvasva' : '') + (x.status === 'elvetett' ? ' · <span class="tag t-lo">elvetve</span>' : '') + '</div>' +
    '<div class="small">' + esc(x.summary) + '</div>' +
    (x.why ? '<div class="small" style="margin-top:4px"><b>Miért fontos:</b> ' + esc(x.why) + '</div>' : '') +
    (x.relevance_reason ? '<div class="xs muted" style="margin-top:3px">Relevancia indoka: ' + esc(x.relevance_reason) + '</div>' : '') +
    (extras ? '<div class="xs" style="margin-top:3px">További források: ' + extras + '</div>' : '') +
    (NW.readonly ? '' : '<div style="margin-top:6px"><button class="btn sm sec" type="button" data-nwact="' + (x.status === 'elvetett' ? 'restore' : 'discard') + '">' + (x.status === 'elvetett' ? 'Visszavétel' : 'Elvetés') + '</button></div>') +
    '</div>';
}

function nwGroups(list){
  var order = nwTopics().map(function(t){ return t.id; }), by = {};
  list.forEach(function(x){ (by[x.topic_id] = by[x.topic_id] || []).push(x); });
  var ids = order.filter(function(id){ return by[id]; }).concat(Object.keys(by).filter(function(id){ return order.indexOf(id) < 0; }));
  return ids.map(function(id){
    var items = by[id].slice().sort(function(a, b){ return b.relevance - a.relevance || (a.published < b.published ? 1 : (a.published > b.published ? -1 : 0)); });
    return '<div class="nw-gh">' + esc(items[0].topic_name) + ' <span class="xs muted">(' + items.length + ')</span></div>' + items.map(nwItemHtml).join('');
  }).join('');
}

function nwResults(){
  var v = nwVisible(), dated = v.list.filter(function(x){ return !x.date_uncertain; }), unc = v.list.filter(function(x){ return x.date_uncertain; });
  $('nw-count').textContent = v.list.length + ' találat látszik' + (v.hiddenRel ? ', ' + v.hiddenRel + ' rejtett az 1-es relevancia miatt' : '') + (v.disc ? ', ' + v.disc + ' elvetett' : '') + '.';
  if (!NW.items.length) { $('nw-res').innerHTML = '<p class="small muted">Még nincs találat. Jelölj ki témaköröket, és indítsd el a gyűjtést.</p>'; $('nw-count').textContent = ''; return; }
  $('nw-res').innerHTML = (dated.length ? nwGroups(dated) : '<p class="small muted">Nincs dátummal rendelkező találat a szűrés szerint.</p>') +
    (unc.length ? '<details style="margin-top:16px"' + (dated.length ? '' : ' open') + '><summary><b>Dátum bizonytalan (' + unc.length + ')</b></summary>' +
      '<p class="xs muted">Ezeknél a forrásból nem derült ki a megjelenés napja, ezért nem ellenőrizhető, hogy az időablakba esnek-e.</p>' + nwGroups(unc) + '</details>' : '');
}

function nwCsv(){
  var list = nwVisible().list;
  var cols = [['Témakör', 'topic_name'], ['Cím', 'title'], ['Link', 'url'], ['Kiadó', 'source_name'], ['Megjelenés', 'published'], ['Dátum bizonytalan', 'date_uncertain'],
    ['Típus', 'source_type'], ['Nyelv', 'lang'], ['Relevancia', 'relevance'], ['Összefoglaló', 'summary'], ['Miért fontos', 'why'], ['Relevancia indoka', 'relevance_reason']];
  var q = function(v){ v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  var csv = '﻿' + cols.map(function(c){ return q(c[0]); }).join(';') + '\r\n' + list.map(function(x){
    return cols.map(function(c){ return q(c[1] === 'date_uncertain' ? (x.date_uncertain ? 'igen' : 'nem') : (c[1] === 'source_type' ? nwTypeName(x.source_type) : x[c[1]])); }).join(';'); }).join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'hirek_es_szakmai_forrasok.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}

function nwPreview(topicId, part){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  call('newsPreview', { tpl_id: NW.meta.tpl.tpl_id, topic_id: topicId, days: Math.round(Number($('nw-days').value)) || NW.days, part: part || 1 }).then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? · ' + d.topic.nev;
    var p = d.plan;
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">Pontosan ez a szöveg megy a modellnek, a sablonod és a témakör mezőivel kitöltve. A prompt részei: ' +
      d.parts.map(function(x){ return esc(x.label) + (x.role === 'user' ? ' (felhasználói üzenet)' : '') + (x.locked ? ' (zárolt)' : ''); }).join(', ') + '. ' +
      'A forrásszám ' + p.sources + ', ezért ' + p.calls + ' hívás fut' + (p.calls > 1 ? ' (ez az ' + d.part + '. hívás)' : '') + ', hívásonként legfeljebb ' + p.searches + ' webkereséssel és ' + p.fetches + ' oldal megnyitásával. ' +
      (d.known_n ? 'A témakör ' + d.known_n + ' már ismert találatának címe is bekerül, hogy ne ismétlődjenek. ' : '') +
      (d.learned_on ? 'A tanult irányelvek be vannak kapcsolva. ' : '') + (isAdmin() ? 'A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      '<label class="f">Rendszerüzenet (szerep, szabályok, kizárások, kimenet)</label><textarea class="pt" readonly rows="14">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet (kutatói kontextus, feladat' + (d.known_n ? ', ismert találatok' : '') + ')</label><textarea class="pt" readonly rows="14">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

function nwSet(id, status){
  $('nw-err').textContent = '';
  call('newsSet', { news_id: id, status: status }).then(function(){
    NW.items.forEach(function(x){ if (x.news_id === id) x.status = status; });
    nwResults(); refreshTopicCounts();
  }).catch(function(e){ $('nw-err').textContent = e.message; });
}

$('t-news').addEventListener('click', function(ev){
  var sel = ev.target.closest('[data-nwsel]');
  if (sel) { NW.sel[sel.getAttribute('data-nwsel')] = sel.checked; return; }
  var b = ev.target.closest('[data-nwact]');
  if (!b) return;
  var act = b.getAttribute('data-nwact'), top = b.closest('[data-nwtid]'), it = b.closest('[data-nwnid]');
  if (act === 'gotpl') { var tb = document.querySelector('[data-tab="tpl"]'); if (tb) tb.click(); return; }
  if (act === 'stop') { NW.stop = true; b.disabled = true; return; }
  if (act === 'csv') return nwCsv();
  if (act === 'preview' && top) return nwPreview(top.getAttribute('data-nwtid'), 1);
  if (NW.busy) return;
  if (act === 'runall') return nwRunTopics(nwTopics().filter(function(t){ return NW.sel[t.id] && !t.ki; }).map(function(t){ return t.id; }));
  if (act === 'runone' && top) return nwRunTopics([top.getAttribute('data-nwtid')]);
  if (act === 'discard' && it) return nwSet(it.getAttribute('data-nwnid'), 'elvetett');
  if (act === 'restore' && it) return nwSet(it.getAttribute('data-nwnid'), 'aktiv');
});
$('t-news').addEventListener('input', function(ev){
  if (ev.target.id === 'nw-f-q') { NW.f.q = ev.target.value; nwResults(); }
});
$('t-news').addEventListener('change', function(ev){
  var id = ev.target.id;
  if (id === 'nw-f-topic') { NW.f.topic = ev.target.value; nwResults(); }
  else if (id === 'nw-f-rel1') { NW.f.rel1 = ev.target.checked; nwResults(); }
  else if (id === 'nw-f-dis') { NW.f.dis = ev.target.checked; nwResults(); }
  else if (id === 'nw-days') { NW.days = Math.round(Number(ev.target.value)) || NW.days; }
});
