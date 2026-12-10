/* ---------- 2.0: Kiinduló sablonok és témakörterv ---------- */
var TPL = { meta: null, items: [], cur: null, readonly: false, dirty: false, busy: false, regen: null };

function tplEnter(){
  $('tp-err').textContent = '';
  var p = TPL.meta ? Promise.resolve(TPL.meta) : call('tplMeta').then(function(m){ TPL.meta = m; return m; });
  return p.then(function(){ return call('tplList'); }).then(function(d){
    TPL.items = d.items; TPL.readonly = !!d.readonly;
    if (TPL.cur && !TPL.items.some(function(x){ return x.tpl_id === TPL.cur.tpl_id; })) TPL.cur = null;
    if (TPL.cur) TPL.cur = TPL.items.filter(function(x){ return x.tpl_id === TPL.cur.tpl_id; })[0];
    if (!TPL.cur && TPL.items.length) TPL.cur = TPL.items.filter(function(x){ return x.active; })[0] || TPL.items[0];
    tplRenderList(); tplRenderEditor(); tplBadge();
  }).catch(function(e){ $('tp-err').textContent = e.message; });
}

function tplBadge(){
  var a = TPL.items.filter(function(x){ return x.active; })[0];
  $('tp-active').innerHTML = a ? 'Aktív sablon: <b>' + esc(a.name) + '</b>' + (a.plan ? ' · ' + tplOnTopics(a).length + ' témakör' : ' · még nincs témakörterv') :
    (TPL.items.length ? 'Nincs aktív sablon.' : '');
}
function tplOnTopics(t){ return ((t.plan && t.plan.temakorok) || []).filter(function(x){ return !x.ki; }); }

function tplRenderList(){
  var ro = TPL.readonly;
  show('tp-new', !ro);
  $('tp-ro').classList.toggle('hidden', !ro);
  if (!TPL.items.length) {
    $('tp-list').innerHTML = '<p class="small muted">' + (ro ? 'Ennek a felhasználónak még nincs sablonja.' : 'Még nincs sablonod. Az első sablon automatikusan aktív lesz.') + '</p>';
    return;
  }
  $('tp-list').innerHTML = TPL.items.map(function(t){
    var on = TPL.cur && TPL.cur.tpl_id === t.tpl_id;
    return '<div class="tp-item' + (on ? ' on' : '') + '" data-tpopen="' + esc(t.tpl_id) + '" role="button" tabindex="0">' +
      '<div class="tp-name">' + esc(t.name) + '</div>' +
      '<div class="xs muted">' + (t.active ? '<span class="tag t-ok">aktív</span> ' : '') +
      (t.plan ? tplOnTopics(t).length + ' témakör' : 'nincs témakörterv') + ' · ' + esc(String(t.updated_at || '').slice(0, 16)) + '</div></div>';
  }).join('');
}

function tplFieldHtml(d, v, ro){
  var dis = ro ? ' disabled' : '', id = 'tpf-' + d.id;
  var h = '<div class="tp-f' + (d.area || d.list || d.id === 'tema' ? ' wide' : '') + '"><label class="f" for="' + id + '">' + esc(d.label) + (d.req ? ' *' : '') + '</label>';
  if (d.multi) {
    h += '<div class="chips" id="' + id + '">' + d.multi.map(function(o){
      var c = (v || []).indexOf(o.id) >= 0;
      return '<label class="chip' + (c ? ' on' : '') + '"><input type="checkbox" value="' + esc(o.id) + '"' + (c ? ' checked' : '') + dis + ' style="display:none">' + esc(o.name) + '</label>';
    }).join('') + '</div>';
  } else if (d.num) {
    h += '<input id="' + id + '" type="number" min="' + d.min + '" max="' + d.max + '" value="' + esc(v == null || v === '' ? d.dflt : v) + '"' + dis + '>';
    h += '<div class="mhelp">Alapérték ' + d.dflt + ', legfeljebb ' + d.max + '. Témakörönként felülírható.</div>';
  } else if (d.list) {
    h += '<textarea id="' + id + '" rows="3"' + dis + '>' + esc((v || []).join('\n')) + '</textarea>';
  } else if (d.area) {
    h += '<textarea id="' + id + '" rows="2"' + dis + '>' + esc(v || '') + '</textarea>';
  } else {
    h += '<input id="' + id + '" type="text" maxlength="' + d.max + '" value="' + esc(v || '') + '"' + dis + '>';
  }
  if (d.help && !d.num) h += '<div class="mhelp">' + esc(d.help) + '</div>';
  return h + '</div>';
}

function tplReadFields(){
  var f = {};
  TPL.meta.fields.forEach(function(d){
    var el = $('tpf-' + d.id);
    if (d.multi) f[d.id] = Array.prototype.map.call(el.querySelectorAll('input:checked'), function(i){ return i.value; });
    else f[d.id] = el.value;
  });
  return f;
}

function tplRenderEditor(){
  var t = TPL.cur, ro = TPL.readonly, m = TPL.meta;
  if (!t && !TPL.creating) { $('tp-ed').innerHTML = ''; return; }
  var f = t ? t.fields : { nyelvek: ['hu', 'en'], forrastipusok: ['hirek', 'szakmai', 'hatosagi', 'statisztika'], forrasszam: m.srcDefault };
  var h = '<div class="card"><div class="pp-h" style="justify-content:space-between"><h2 style="margin:0">' + (t ? esc(t.name) : 'Új sablon') +
    (t && t.active ? ' <span class="tag t-ok">aktív</span>' : '') + '</h2>';
  if (t && !ro) h += '<div class="row">' + (t.active ? '' : '<button class="btn sm" type="button" data-tpact="activate">Aktívvá tétel</button>') +
    '<button class="btn sm sec" type="button" data-tpact="copy">Másolás</button><button class="btn sm sec" type="button" data-tpact="delete">Törlés</button></div>';
  h += '</div><p class="small muted" style="margin-top:4px">Minél konkrétabb a sablon, annál jobb témaköröket és találatokat kapsz. A kötelező mezők: név, terület, doktori téma, legalább 3 kulcsfogalom.</p>';
  h += '<div class="tp-grid">' + m.fields.map(function(d){ return tplFieldHtml(d, f[d.id], ro); }).join('') + '</div>';
  if (!ro) h += '<div class="row" style="margin-top:12px"><button class="btn" type="button" id="tp-save">' + (t ? 'Sablon mentése' : 'Sablon létrehozása') + '</button>' +
    (TPL.creating ? '<button class="btn sec" type="button" id="tp-cancel">Mégse</button>' : '') + '<span class="small muted" id="tp-save-o"></span></div>';
  h += '</div>';
  if (t) h += '<div id="tp-plan"></div>';
  $('tp-ed').innerHTML = h;
  Array.prototype.forEach.call($('tp-ed').querySelectorAll('.chips input'), function(i){
    i.addEventListener('change', function(){ i.parentNode.classList.toggle('on', i.checked); });
  });
  if (t) tplRenderPlan();
}

/* ---------- Témakörterv ---------- */
function tplLines(a){ return (a || []).join('\n'); }
function tplSplit(s){ return String(s || '').split(/\n+/).map(function(x){ return x.trim(); }).filter(String); }

function tplRenderPlan(){
  var t = TPL.cur, ro = TPL.readonly, pl = t.plan, h = '<div class="card" style="margin-top:14px">';
  h += '<div class="pp-h" style="justify-content:space-between"><h2 style="margin:0">Témakörterv</h2>' +
    '<button class="btn sm sec" type="button" data-tpact="preview">Mit kap a modell?</button></div>';
  if (!pl) {
    h += '<p class="small muted">A sablonból az AI 5-8 figyelendő témakört javasol, mindegyikhez magyar és angol keresőkifejezésekkel, valamint tudományos (OpenAlex) kifejezésekkel. Utána szabadon átírhatod, törölheted, bővítheted, vagy indoklással újragenerálhatod.</p>';
    if (!ro) h += tplRunBox(false);
    $('tp-plan').innerHTML = h + '</div>';
    if (!ro) modelSelect('tp-model', TPL.meta.defaultModel);
    return;
  }
  h += '<div class="xs muted">' + (pl.kezi ? 'Kézzel módosítva' : 'AI-javaslat') + ' · készült: ' + esc(String(pl.generated_at || '').slice(0, 16)) +
    (pl.model ? ' · ' + esc(pl.model) : '') + (pl.prompt_ver !== undefined ? ' · prompt v' + esc(pl.prompt_ver) : '') +
    (pl.cost_usd ? ' · ' + Number(pl.cost_usd).toFixed(3) + ' USD' : '') + (t.history.length ? ' · ' + t.history.length + ' korábbi változat' : '') + '</div>';
  if (pl.megjegyzes) h += '<div class="notice small" style="margin:10px 0"><b>A terv logikája:</b> ' + esc(pl.megjegyzes) + '</div>';
  if (pl.indoklas) h += '<div class="xs muted">Az utolsó újragenerálás kérése: ' + esc(pl.indoklas) + '</div>';
  h += '<div id="tp-topics">' + pl.temakorok.map(function(x, i){ return tplTopicHtml(x, i, pl.temakorok.length, ro); }).join('') + '</div>';
  if (!ro) {
    h += '<div class="row" style="margin-top:10px"><button class="btn sec sm" type="button" data-tpact="addtopic">+ Új témakör</button>' +
      '<button class="btn" type="button" id="tp-plan-save">Terv mentése</button><span class="small" id="tp-dirty"></span></div>';
    h += '<details class="tp-regen" style="margin-top:14px"><summary><b>A teljes terv újragenerálása</b></summary>' + tplRunBox(true) + '</details>';
  }
  $('tp-plan').innerHTML = h + '</div>';
  if (!ro) modelSelect('tp-model', TPL.meta.defaultModel);
  tplDirty(TPL.dirty);
  Array.prototype.forEach.call($('tp-topics').querySelectorAll('input,textarea,select'), function(el){
    el.addEventListener('input', function(){ tplDirty(true); });
    el.addEventListener('change', function(){ tplDirty(true); });
  });
}

function tplRunBox(regen){
  return '<div class="grid2" style="margin-top:8px">' +
    (regen ? '<div><label class="f" for="tp-why">Mit változtasson? (nem kötelező, de sokat segít)</label><textarea id="tp-why" rows="3" placeholder="pl. kevésbé hírszerű, inkább szabályozás és statisztika; legyen külön témakör az uniós jogalkotásra"></textarea>' +
      '<div class="mhelp">Az előző terv témaköreit is megkapja, és ami jó volt, megtartja. Az előző változat elmentődik.</div></div>' : '') +
    '<div><label class="f" for="tp-model">Modell</label><select id="tp-model"></select><div class="mhelp" id="tp-model-h"></div></div></div>' +
    '<div class="row" style="margin-top:10px"><button class="btn" type="button" data-tpact="run">' + (regen ? 'Újragenerálás' : 'Témakörterv készítése') + '</button>' +
    '<span class="small muted" id="tp-run-o">Általában 20-60 másodperc.' + (ownKeyMode() ? (serverKeyMode() ? ' A szerver kulcsával, az admin engedélyével.' : ' A saját API-kulcsoddal.') : '') + '</span></div>';
}

function tplTopicHtml(x, i, n, ro){
  var dis = ro ? ' disabled' : '', p = 'tpt-' + i + '-';
  var h = '<div class="tp-topic' + (x.ki ? ' off' : '') + '" data-tpi="' + i + '" data-tpid="' + esc(x.id || '') + '">';
  h += '<div class="pp-h" style="justify-content:space-between"><div class="row" style="flex:1;min-width:240px"><span class="rb-num">' + (i + 1) + '</span>' +
    '<input type="text" id="' + p + 'nev" value="' + esc(x.nev) + '" aria-label="A témakör neve" style="flex:1;font-weight:600"' + dis + '></div>';
  if (!ro) h += '<div class="row"><button class="btn sm sec" type="button" data-tpact="up" title="Feljebb"' + (i ? '' : ' disabled') + '>↑</button>' +
    '<button class="btn sm sec" type="button" data-tpact="down" title="Lejjebb"' + (i < n - 1 ? '' : ' disabled') + '>↓</button>' +
    (x.id ? '<button class="btn sm sec" type="button" data-tpact="regen1">Újragenerálás</button>' : '') +
    '<button class="btn sm sec" type="button" data-tpact="del1">Törlés</button></div>';
  h += '</div>';
  h += '<div class="tp-grid">' +
    '<div class="tp-f wide"><label class="f" for="' + p + 'leiras">Mi tartozik ide</label><textarea id="' + p + 'leiras" rows="2"' + dis + '>' + esc(x.leiras) + '</textarea></div>' +
    (x.kapcsolat_a_temahoz ? '<div class="tp-f wide xs muted"><b>Kapcsolat a doktori témához:</b> ' + esc(x.kapcsolat_a_temahoz) + '</div>' : '') +
    '<div class="tp-f"><label class="f" for="' + p + 'hu">Magyar keresőkifejezések (soronként)</label><textarea id="' + p + 'hu" rows="4"' + dis + '>' + esc(tplLines(x.kereses_hu)) + '</textarea></div>' +
    '<div class="tp-f"><label class="f" for="' + p + 'en">Angol keresőkifejezések (soronként)</label><textarea id="' + p + 'en" rows="4"' + dis + '>' + esc(tplLines(x.kereses_en)) + '</textarea></div>' +
    '<div class="tp-f"><label class="f" for="' + p + 'oa">Tudományos (OpenAlex) kifejezések</label><textarea id="' + p + 'oa" rows="3"' + dis + '>' + esc(tplLines(x.openalex)) + '</textarea></div>' +
    '<div class="tp-f"><label class="f" for="' + p + 'kiz">Kizárások (soronként)</label><textarea id="' + p + 'kiz" rows="3"' + dis + '>' + esc(tplLines(x.kizarasok)) + '</textarea></div>' +
    '<div class="tp-f"><label class="f" for="' + p + 'tempo">Jelleg</label><select id="' + p + 'tempo"' + dis + '><option value="gyors"' + (x.tempo !== 'lassu' ? ' selected' : '') + '>Gyorsan változó (hírek, szabályozás)</option><option value="lassu"' + (x.tempo === 'lassu' ? ' selected' : '') + '>Lassan változó (kutatás, trendek)</option></select></div>' +
    '<div class="tp-f"><label class="f" for="' + p + 'n">Források száma</label><input type="number" id="' + p + 'n" min="1" max="' + TPL.meta.srcMax + '" value="' + esc(x.forrasszam || '') + '" placeholder="sablon szerint: ' + esc(TPL.cur.fields.forrasszam) + '"' + dis + '>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="' + p + 'off"' + (x.ki ? ' checked' : '') + dis + '> Kikapcsolva (a gyűjtés kihagyja)</label></div>' +
    '</div>';
  h += '<div class="tp-one hidden" id="' + p + 'box"></div>';
  return h + '</div>';
}

function tplReadTopics(){
  return Array.prototype.map.call($('tp-topics').querySelectorAll('.tp-topic'), function(el){
    var i = el.getAttribute('data-tpi'), p = 'tpt-' + i + '-', old = TPL.cur.plan.temakorok[Number(i)] || {};
    return { id: el.getAttribute('data-tpid') || '', nev: $(p + 'nev').value, leiras: $(p + 'leiras').value,
      kapcsolat_a_temahoz: old.kapcsolat_a_temahoz || '', tempo: $(p + 'tempo').value,
      kereses_hu: tplSplit($(p + 'hu').value), kereses_en: tplSplit($(p + 'en').value), openalex: tplSplit($(p + 'oa').value),
      kizarasok: tplSplit($(p + 'kiz').value), forrasszam: $(p + 'n').value === '' ? '' : Number($(p + 'n').value), ki: $(p + 'off').checked };
  });
}

function tplDirty(on){
  TPL.dirty = !!on;
  if ($('tp-dirty')) $('tp-dirty').innerHTML = on ? '<span class="tag t-mid">El nem mentett módosítások</span>' : '';
}

/** A szerkesztett terv mentése (ha van mit). */
function tplSavePlan(){
  if (!TPL.dirty) return Promise.resolve();
  return call('tplSavePlan', { tpl_id: TPL.cur.tpl_id, plan: { temakorok: tplReadTopics() } }).then(function(d){
    tplReplace(d.tpl); tplDirty(false);
  });
}

function tplReplace(t){
  TPL.items = TPL.items.map(function(x){ return x.tpl_id === t.tpl_id ? t : x; });
  TPL.cur = t; tplRenderList(); tplBadge();
}

function tplWorking(on, msg){
  TPL.busy = on;
  Array.prototype.forEach.call($('t-tpl').querySelectorAll('button'), function(b){ b.disabled = on; });
  if (msg !== undefined && $('tp-run-o')) $('tp-run-o').innerHTML = msg;
}

function tplRun(){
  var why = $('tp-why') ? $('tp-why').value.trim() : '', model = $('tp-model').value, t0 = Date.now();
  if (TPL.cur.plan && TPL.dirty && !window.confirm('Az el nem mentett módosításaid elmentődnek az előző változatba, és a terv újragenerálódik. Folytatod?')) return;
  $('tp-err').textContent = '';
  tplWorking(true, '<span class="spin"></span>A témakörterv készül...');
  tplSavePlan().then(function(){ return call('tplPlan', { tpl_id: TPL.cur.tpl_id, model: model, indoklas: why }); }).then(function(d){
    tplDirty(false); tplReplace(d.tpl); tplRenderEditor();
    $('tp-err').textContent = '';
    toastTpl('Kész: ' + d.tpl.plan.temakorok.length + ' témakör, ' + Math.round((Date.now() - t0) / 1000) + ' mp, ' + Number(d.cost_usd || 0).toFixed(3) + ' USD.');
  }).catch(function(e){ $('tp-err').textContent = e.message; tplWorking(false, ''); }).then(function(){ tplWorking(false); });
}

function toastTpl(msg){ $('tp-msg').textContent = msg; setTimeout(function(){ if ($('tp-msg').textContent === msg) $('tp-msg').textContent = ''; }, 9000); }

function tplOneBox(el){
  var i = el.getAttribute('data-tpi'), box = $('tpt-' + i + '-box');
  if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  box.innerHTML = '<label class="f" for="tpt-' + i + '-why">Mit változtasson ezen a témakörön? (nem kötelező)</label>' +
    '<textarea id="tpt-' + i + '-why" rows="2" placeholder="pl. legyen benne az uniós szabályozás is; kevesebb általános kifejezés"></textarea>' +
    '<div class="row" style="margin-top:8px"><button class="btn sm" type="button" data-tpact="regen1go">Témakör újragenerálása</button>' +
    '<button class="btn sm sec" type="button" data-tpact="preview1">Mit kap a modell?</button><span class="xs muted" id="tpt-' + i + '-o">A többi témakört is megkapja, hogy ne legyen átfedés. A forrásszám és a kikapcsolás megmarad.</span></div>';
  box.classList.remove('hidden');
}

function tplRegenOne(el){
  var i = el.getAttribute('data-tpi'), id = el.getAttribute('data-tpid'), o = $('tpt-' + i + '-o');
  var why = $('tpt-' + i + '-why').value.trim(), model = $('tp-model') ? $('tp-model').value : TPL.meta.defaultModel;
  $('tp-err').textContent = '';
  tplWorking(true); o.innerHTML = '<span class="spin"></span>Készül...';
  tplSavePlan().then(function(){ return call('tplTopic', { tpl_id: TPL.cur.tpl_id, topic_id: id, model: model, indoklas: why }); }).then(function(d){
    tplReplace(d.tpl); tplRenderPlan(); toastTpl('A(z) ' + (Number(i) + 1) + '. témakör megújult (' + Number(d.cost_usd || 0).toFixed(3) + ' USD).');
  }).catch(function(e){ $('tp-err').textContent = e.message; if (o) o.textContent = ''; }).then(function(){ tplWorking(false); });
}

function tplPreview(key, topicId, why){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  var go = function(){ return call('tplPreview', { tpl_id: TPL.cur.tpl_id, key: key, topic_id: topicId, indoklas: why || '' }); };
  (TPL.dirty && !TPL.readonly ? tplSavePlan().then(go) : go()).then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? · ' + d.name + ' (v' + d.version + ')';
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">Pontosan ez a szöveg megy a modellnek, a sablonod mezőivel kitöltve. A prompt részei: ' +
      d.parts.map(function(p){ return esc(p.label) + (p.role === 'user' ? ' (felhasználói üzenet)' : '') + (p.locked ? ' (zárolt)' : ''); }).join(', ') + '.' +
      (d.learned_on ? ' A tanult irányelvek be vannak kapcsolva.' : '') + (isAdmin() ? ' A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      '<label class="f">Rendszerüzenet (szerep, feladat, szabályok, kimenet)</label><textarea class="pt" readonly rows="14">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet (kutatói kontextus' + (/újragenerálás|kérése/.test(d.user) ? ', újragenerálási kérés' : '') + ')</label><textarea class="pt" readonly rows="12">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

$('tp-pv-close').addEventListener('click', function(){ show('tp-pv', false); });
$('tp-pv').addEventListener('click', function(ev){ if (ev.target === $('tp-pv')) show('tp-pv', false); });
$('tp-new').addEventListener('click', function(){
  if (TPL.dirty && !window.confirm('A témakörtervben el nem mentett módosítások vannak. Elveted őket?')) return;
  tplDirty(false); TPL.creating = true; TPL.cur = null; tplRenderList(); tplRenderEditor();
});

$('t-tpl').addEventListener('click', function(ev){
  var it = ev.target.closest('[data-tpopen]');
  if (it) {
    if (TPL.dirty && !window.confirm('A témakörtervben el nem mentett módosítások vannak. Elveted őket?')) return;
    tplDirty(false); TPL.creating = false;
    TPL.cur = TPL.items.filter(function(x){ return x.tpl_id === it.getAttribute('data-tpopen'); })[0];
    tplRenderList(); tplRenderEditor(); return;
  }
  if (ev.target.id === 'tp-save') return tplSaveFields();
  if (ev.target.id === 'tp-cancel') { TPL.creating = false; TPL.cur = TPL.items.filter(function(x){ return x.active; })[0] || TPL.items[0] || null; tplRenderList(); tplRenderEditor(); return; }
  if (ev.target.id === 'tp-plan-save') {
    $('tp-err').textContent = '';
    return tplSavePlan().then(function(){ tplRenderPlan(); toastTpl('A terv elmentve.'); }).catch(function(e){ $('tp-err').textContent = e.message; });
  }
  var b = ev.target.closest('[data-tpact]');
  if (!b || TPL.busy) return;
  var act = b.getAttribute('data-tpact'), top = b.closest('.tp-topic');
  if (act === 'activate' || act === 'copy' || act === 'delete') {
    if (act === 'delete' && !window.confirm('Biztosan törlöd a(z) "' + TPL.cur.name + '" sablont a témakörtervével együtt?')) return;
    $('tp-err').textContent = '';
    var action = { activate: 'tplActivate', copy: 'tplCopy', delete: 'tplDelete' }[act];
    return call(action, { tpl_id: TPL.cur.tpl_id }).then(function(d){
      TPL.items = d.items;
      if (act === 'copy') TPL.cur = d.items.filter(function(x){ return x.tpl_id === d.saved; })[0];
      else if (act === 'delete') TPL.cur = d.items.filter(function(x){ return x.active; })[0] || d.items[0] || null;
      else TPL.cur = d.items.filter(function(x){ return x.tpl_id === TPL.cur.tpl_id; })[0];
      tplDirty(false); tplRenderList(); tplRenderEditor(); tplBadge();
    }).catch(function(e){ $('tp-err').textContent = e.message; });
  }
  if (act === 'run') return tplRun();
  if (act === 'preview') return tplPreview('tpl_plan', '', $('tp-why') ? $('tp-why').value : '');
  if (act === 'addtopic') {
    var cur = tplReadTopics(); cur.push({ id: '', nev: 'Új témakör', leiras: '', kereses_hu: [], kereses_en: [], openalex: [], kizarasok: [], tempo: 'gyors' });
    TPL.cur.plan.temakorok = cur; tplRenderPlan(); tplDirty(true);
    var last = $('tp-topics').lastElementChild; if (last) last.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (!top) return;
  var i = Number(top.getAttribute('data-tpi')), list = tplReadTopics();
  if (act === 'up' || act === 'down') {
    var j = act === 'up' ? i - 1 : i + 1; var x = list[i]; list[i] = list[j]; list[j] = x;
    TPL.cur.plan.temakorok = list; tplRenderPlan(); tplDirty(true); return;
  }
  if (act === 'del1') {
    if (!window.confirm('Törlöd a(z) "' + list[i].nev + '" témakört? (A mentésig visszavonható az oldal frissítésével.)')) return;
    list.splice(i, 1); TPL.cur.plan.temakorok = list; tplRenderPlan(); tplDirty(true); return;
  }
  if (act === 'regen1') return tplOneBox(top);
  if (act === 'regen1go') return tplRegenOne(top);
  if (act === 'preview1') return tplPreview('tpl_topic', top.getAttribute('data-tpid'), $('tpt-' + i + '-why').value);
});

function tplSaveFields(){
  var b = $('tp-save'), f = tplReadFields();
  $('tp-err').textContent = ''; b.disabled = true;
  call('tplSave', { tpl_id: TPL.cur ? TPL.cur.tpl_id : '', fields: f }).then(function(d){
    TPL.items = d.items; TPL.creating = false;
    TPL.cur = d.items.filter(function(x){ return x.tpl_id === d.saved; })[0];
    tplRenderList(); tplRenderEditor(); tplBadge();
    toastTpl(TPL.cur.plan ? 'A sablon elmentve. Ha a módosítás érinti a témaköröket, generáld újra a tervet.' : 'A sablon elmentve. Most elkészítheted a témakörtervet.');
  }).catch(function(e){ $('tp-err').textContent = e.message; }).then(function(){ if ($('tp-save')) $('tp-save').disabled = false; });
}
