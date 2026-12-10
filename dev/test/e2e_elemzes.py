# Elemzés és Kutatási terv fül: böngészős végponttól végpontig. Előtte: node dev/test/server_an.js (friss indítással, port 8788).
import json, urllib.request, os, re, time
from playwright.sync_api import sync_playwright
LEAK = []
def fwd(route, path):
    body = route.request.post_data or ''
    if path == '/api' and 'sk-ant-STUDENT' in body: LEAK.append(body[:200])
    if path == '/api' and '"action":"home"' in body.replace(' ', ''): time.sleep(1.5)  # lassú háttér: a kezdőadatok később érkeznek, mint a sablon fül adatai
    req = urllib.request.Request('http://127.0.0.1:8788' + path, data=body.encode(), headers={'content-type': 'application/json', 'x-api-key': route.request.headers.get('x-api-key', '')}, method='POST')
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=urllib.request.urlopen(req).read())
def stats(): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8788/stats', data=b'{}', method='POST')).read())
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PAGE = '/tmp/udp_e2e_an_page.html'
open(PAGE, 'w', encoding='utf-8').write(re.sub(r"var API_URL = '[^']*';", "var API_URL = 'https://script.google.com/macros/s/TEST/exec';", open(os.path.join(ROOT, 'index-dev.html'), encoding='utf-8').read()))
os.chdir('/tmp')
errs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 1000})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'ERR_TUNNEL' not in m.text else None)
    pg.on('dialog', lambda d: d.accept())
    pg.route('https://script.google.com/**', lambda r: fwd(r, '/api'))
    pg.route('https://api.anthropic.com/**', lambda r: fwd(r, '/claude'))
    pg.goto('file://' + PAGE)
    pg.fill('#l-user', 'hal1'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)')
    assert not any(pg.is_visible('#nav-' + x) for x in ('radar', 'brief', 'research')), 'a régi fülek a hallgatónak rejtettek'
    pg.wait_for_selector('#t-tpl:not(.hidden)'); pg.wait_for_timeout(2500); assert not pg.is_visible('#e-app') or pg.inner_text('#e-app') == ''; assert pg.inner_text('#tp-err') == '' if pg.locator('#tp-err').count() else True
    pg.click('#nav-keys'); pg.fill('#k-anth', 'sk-ant-STUDENT-123'); pg.click('#f-keys button[type=submit]')
    # ---- Mélyfúrás
    pg.click('#nav button[data-tab=dv]'); pg.wait_for_selector('#dv-main:not(.hidden)')
    pg.wait_for_function("document.querySelectorAll('#dv-list input[data-dvk]').length >= 5", timeout=10000)
    assert pg.is_disabled('#dv-run')
    n0 = pg.locator('#dv-list input[data-dvk]').count()
    for i in range(7):
        if i < 6: pg.locator('#dv-list input[data-dvk]').nth(i).check()
    assert pg.inner_text('#dv-selcount') == '(6 / 6)', pg.inner_text('#dv-selcount')
    assert pg.locator('#dv-list input[data-dvk]:not(:checked)').first.is_disabled(), 'a 7. tétel nem jelölhető'
    for i in range(3): pg.click('#dv-sel a[data-dvdrop] >> nth=0')
    assert pg.inner_text('#dv-selcount') == '(3 / 6)'
    pg.fill('#dv-focus', 'külső változók'); pg.check('#dv-web')
    pg.click('[data-dvact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'külső változók' in pg.input_value('#tp-pv textarea >> nth=1') and 'legfeljebb 6 keresés' in pg.input_value('#tp-pv textarea >> nth=0'); pg.click('#tp-pv-close')
    cl0 = stats()['browserClaude']
    pg.click('#dv-run'); pg.wait_for_selector('#dv-out .an-doc', timeout=40000)
    st = stats(); assert st['browserClaude'] - cl0 == 1 and st['serverClaude'] == 0
    d = pg.text_content('#dv-out')
    assert 'Mélyfúrás teszt' in d and 'Kutatási változók' in d and 'Nyitott kérdések' in d and 'Kapcsolódó források' in d and 'Talált' in d and 'Kitalált' not in d, d[:900]
    assert pg.locator('#dv-hist .tp-item').count() == 1
    pg.screenshot(path='dv1_melyfuras.png', full_page=True)
    # ---- Elemzés
    pg.click('#nav button[data-tab=an]'); pg.wait_for_selector('#an-main:not(.hidden)')
    assert pg.locator('#an-flt input[data-fk=topic]').count() == 3
    pg.wait_for_function("document.querySelector('#an-stats').textContent.indexOf('forrás kerül be') >= 0", timeout=10000)
    t = pg.inner_text('#an-stats'); assert '10 forrás kerül be' in t and 'nincs AI-val értékelve' in t, t
    assert pg.is_enabled('#an-run')
    # gyűjtési kör szerinti szűrés
    assert pg.locator('#an-flt input[data-rid]').count() == 1 and 'mind' in pg.text_content('#an-runs-sum')
    pg.click('#an-flt .flt-runs summary'); pg.check('#an-flt input[data-rid=RUN1]')
    pg.wait_for_function("document.querySelector('#an-stats').textContent.indexOf('2 forrás kerül be') >= 0", timeout=10000)
    assert '1 kijelölve' in pg.text_content('#an-runs-sum') and pg.is_disabled('#an-run'), 'két forrás kevés az elemzéshez'
    pg.click('[data-fk=runsclear]')
    pg.wait_for_function("document.querySelector('#an-stats').textContent.indexOf('10 forrás kerül be') >= 0", timeout=10000)
    assert pg.is_enabled('#an-run') and 'mind' in pg.text_content('#an-runs-sum')
    # szűrő: csak az első témakör, tudományos nélkül -> keves forras, a gomb letilt
    pg.uncheck('[data-fk=sci]'); pg.uncheck('#an-flt input[data-tid] >> nth=1'); pg.uncheck('#an-flt input[data-tid] >> nth=2')
    pg.fill('#an-minrel', '5') if False else pg.select_option('#an-minrel', '5')
    pg.wait_for_function("document.querySelector('#an-stats').textContent.indexOf('2 forrás kerül be') >= 0", timeout=10000)
    assert 'Legalább 3 kell' in pg.inner_text('#an-stats') and pg.is_disabled('#an-run')
    pg.select_option('#an-minrel', '3'); pg.check('[data-fk=sci]'); pg.check('#an-flt input[data-tid] >> nth=1')
    pg.wait_for_function("document.querySelector('#an-run').disabled === false", timeout=10000)
    # előnézet
    pg.click('[data-anact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'Mit kap a modell?' in pg.inner_text('#tp-pv-title'); assert re.search(r'\[1\] Típus:', pg.input_value('#tp-pv textarea >> nth=1'))
    pg.click('#tp-pv-close')
    cl0 = stats()['browserClaude']
    pg.click('[data-anact=run]'); pg.wait_for_selector('.an-doc', timeout=30000)
    st = stats(); assert st['browserClaude'] - cl0 == 1 and st['serverClaude'] == 0 and set(st['keysSeen']) == {'sk-ant-STUDENT-123'}, st
    d = pg.text_content('#an-out')
    assert 'Elemzés teszt' in d and 'Helyzetkép' in d and 'Forráslista' in d and 'Olvasási javaslat' in d and 'Először ezt' in d and 'Mit keress benne' in d, d[:1500]
    assert 'Egyforrású trend' not in d, 'az egyforrású trendet a backend elveti'
    assert 'Kétforrású trend' in d
    assert pg.locator('#an-out a.ref').count() >= 3 and pg.locator('#an-out a[href^="https://news.example/"]').count() >= 1
    assert 'Mélyfúrások eredménye' in d and 'Mélyfúrás teszt' in d, 'a mélyfúrás bekerült az elemzésbe'
    assert pg.locator('#an-hist .tp-item').count() == 1
    pg.screenshot(path='an1_elemzes.png', full_page=True)
    # előzmény újranyitása
    pg.reload(); pg.wait_for_selector('#v-app:not(.hidden)')
    pg.click('#nav button[data-tab=an]'); pg.wait_for_selector('.an-doc'); assert 'Elemzés teszt' in pg.inner_text('#an-out')
    # ---- Kutatási terv az elemzésből
    pg.click('[data-anact=mkplan]'); pg.wait_for_selector('#kt-main:not(.hidden)')
    assert pg.is_checked('input[name=kt-src][value=an]') and pg.locator('#kt-an option').count() == 1
    pg.fill('#kt-cons', 'Két év, csak publikus adat. ')
    pg.click('[data-ktact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'Két év, csak publikus adat' in pg.input_value('#tp-pv textarea >> nth=1'); pg.click('#tp-pv-close')
    cl0 = stats()['browserClaude']
    pg.click('[data-ktact=create]')
    pg.wait_for_function("document.querySelector('#kt-out').textContent.indexOf('Összehasonlítás és ajánlás') >= 0 && document.querySelector('#kt-out table.kt-cmp')", timeout=40000)
    pg.wait_for_function("document.querySelector('#kt-create').disabled === false", timeout=20000)
    st = stats(); assert st['browserClaude'] - cl0 == 5 and st['serverClaude'] == 0, st['browserClaude'] - cl0
    assert pg.locator('.kt-opt').count() == 3
    o = pg.text_content('#kt-o-A')
    assert 'Kutatási kérdések' in o and 'Hipotézisek' in o and 'Keresési irányok (nem források' in o and 'Induló források' in o, o[:600]
    assert 'Jól megvalósítható' not in pg.text_content('#kt-o-C') and 'Nehezen megvalósítható' in pg.inner_text('#kt-o-C')
    assert 'Közepesen megvalósítható' in pg.text_content('#kt-o-A')
    c = pg.text_content('#kt-out')
    assert 'Ajánlás: A opció' in c and 'Összpont' in c and 'Terv teszt' in c and 'Két év, csak publikus adat' in c
    assert pg.locator('#kt-out table.kt-cmp tbody tr').count() == 7
    assert pg.locator('#kt-o-A .tag', has_text='Ajánlott').count() == 1
    assert pg.locator('#kt-hist .tp-item').count() == 1
    pg.screenshot(path='kt1_terv.png', full_page=True)
    # opció újragenerálása: törli az összehasonlítást
    cl0 = stats()['browserClaude']
    pg.click('#kt-o-B [data-ktact=refresh]')
    pg.wait_for_function("document.querySelector('#kt-o-B') && !document.querySelector('#kt-o-B .dd-run') && document.querySelector('#kt-out').textContent.indexOf('Összehasonlítás indítása') >= 0", timeout=30000)
    assert stats()['browserClaude'] - cl0 == 1
    pg.click('[data-ktact=cmp]'); pg.wait_for_selector('#kt-out table.kt-cmp', timeout=30000)
    # terv közvetlenül a gyűjtésből
    pg.click('input[name=kt-src][value=direct]'); pg.wait_for_selector('#kt-flt .flt')
    pg.wait_for_function("document.querySelector('#kt-stats').textContent.indexOf('forrás kerül be') >= 0", timeout=10000)
    assert pg.is_enabled('#kt-create')
    # ---- admin: olvasásra
    pg.click('#b-logout'); pg.fill('#l-user', 'admin'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)'); pg.wait_for_timeout(400)
    assert all(pg.is_visible('#nav-' + x) for x in ('radar', 'brief', 'research')) and pg.evaluate("getComputedStyle(document.getElementById('nav-radar')).opacity") == '0.5'
    pg.select_option('#viewSel', 'u:hal1'); pg.wait_for_timeout(600)
    pg.click('#nav button[data-tab=an]'); pg.wait_for_selector('.an-doc')
    assert not pg.is_visible('#an-setup') and 'csak olvasásra' in pg.inner_text('#an-active') and pg.locator('[data-anact=mkplan]').count() == 0
    pg.click('#nav button[data-tab=kt]'); pg.wait_for_function("document.getElementById('kt-active').textContent.indexOf('csak olvasásra') >= 0", timeout=10000); pg.wait_for_selector('.kt-opt')
    assert not pg.is_visible('#kt-setup') and pg.locator('[data-ktact=refresh]').count() == 0 and pg.locator('[data-ktact=refreshcmp]').count() == 0
    pg.screenshot(path='kt2_admin.png', full_page=True)
    b.close()
st = stats()
print('leak', LEAK, 'errors', errs)
assert st['serverClaude'] == 0 and not LEAK and not errs
print('E2E ELEMZÉS ÉS TERV OK')
