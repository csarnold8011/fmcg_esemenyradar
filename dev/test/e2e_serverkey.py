# Szerver kulcs engedélyezése hallgatónak: böngészős teszt. Előtte: node dev/test/server_an.js (friss indítással, port 8788).
import json, urllib.request, os, re
from playwright.sync_api import sync_playwright
def fwd(route, path):
    body = route.request.post_data or ''
    req = urllib.request.Request('http://127.0.0.1:8788' + path, data=body.encode(), headers={'content-type': 'application/json'}, method='POST')
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=urllib.request.urlopen(req).read())
def stats(): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8788/stats', data=b'{}', method='POST')).read())
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PAGE = '/tmp/udp_e2e_sk_page.html'
open(PAGE, 'w', encoding='utf-8').write(re.sub(r"var API_URL = '[^']*';", "var API_URL = 'https://script.google.com/macros/s/TEST/exec';", open(os.path.join(ROOT, 'index-dev.html'), encoding='utf-8').read()))
os.chdir('/tmp')
errs = []
REPLY = {'t': ''}
FIELDS = "{nev:'Dok',terulet:'kiskereskedelem',szerep:'kutató',tema:'AI keresletelőrejelzés',kulcsfogalmak:'gépi tanulás; keresletelőrejelzés; demand forecasting',nem_erdekli:'e-sport',foldrajz:'EU',nyelvek:['hu','en'],forrasszam:10}"
def login(pg, u):
    pg.fill('#l-user', u); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login'); pg.wait_for_selector('#v-app:not(.hidden)'); pg.wait_for_timeout(1800)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 1000})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'ERR_TUNNEL' not in m.text else None)
    pg.on('dialog', lambda d: d.accept(REPLY['t']))
    pg.route('https://script.google.com/**', lambda r: fwd(r, '/api'))
    pg.route('https://api.anthropic.com/**', lambda r: fwd(r, '/claude'))
    pg.goto('file://' + PAGE)
    # engedély nélkül: figyelmeztetés kulcs nélkül, nincs szerver kulcs információ
    login(pg, 'hal1')
    assert pg.is_visible('#keynote') and not pg.is_visible('#keyinfo')
    s0 = stats()
    # admin: kapcsoló és keret
    pg.click('#b-logout'); login(pg, 'admin')
    pg.click('#nav-admin'); pg.wait_for_selector('#users input[data-uk=on]')
    assert pg.locator('#users input[data-uk=on]').count() >= 2
    row = pg.locator('#users tr', has_text='hal1')
    row.locator('input[data-uk=on]').check(); row.locator('input[data-uk=usd]').fill('2.5'); row.locator('[data-uk=save]').click()
    pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('a szerver kulcsa engedélyezve') >= 0", timeout=10000)
    row = pg.locator('#users tr', has_text='hal1')
    assert row.locator('input[data-uk=on]').is_checked() and row.locator('input[data-uk=usd]').input_value() == '2.5'
    assert 'a szerver kulcsát használja' in pg.locator('#users tr', has_text='admin').first.inner_text()
    pg.screenshot(path='sk1_admin.png', full_page=True)
    # hallgató: nem kell kulcs, a hívás a szerveren fut
    pg.click('#b-logout'); login(pg, 'hal1')
    assert not pg.is_visible('#keynote') and pg.is_visible('#keyinfo')
    k = pg.inner_text('#keyinfo'); assert 'A szerver kulcsa engedélyezve' in k and '/ 2.5 USD' in k, k
    pg.click('#nav-keys'); assert 'szerver kulcsa használható' in pg.inner_text('#k-st')
    pg.screenshot(path='sk2_hallgato.png', full_page=True)
    r = pg.evaluate("call('tplSave',{fields:" + FIELDS + "}).then(function(x){ return call('tplPlan',{tpl_id:x.items[0].tpl_id}); }).then(function(x){ return 'ok:' + x.tpl.plan.temakorok.length; })")
    assert r == 'ok:3', r
    s1 = stats(); assert s1['serverClaude'] - s0['serverClaude'] == 1 and s1['browserClaude'] == s0['browserClaude'], (s0, s1)
    # Opus nem választható a szerver kulcsával
    e = pg.evaluate("call('tplList',{}).then(function(x){ return call('tplPlan',{tpl_id:x.items[0].tpl_id, model:'claude-opus-5-5'}).then(function(){return 'nincs hiba';}, function(e){return e.message;}); })")
    assert 'admin vagy saját API-kulccsal' in e, e
    # saját kulcs megadása: elsőbbséget élvez, a böngésző hív
    pg.fill('#k-anth', 'sk-ant-STUDENT-123'); pg.click('#f-keys button[type=submit]')
    assert 'Saját kulcsot is megadtál' in pg.inner_text('#keyinfo')
    r = pg.evaluate("call('tplList',{}).then(function(x){ return call('tplPlan',{tpl_id:x.items[0].tpl_id}); }).then(function(x){ return 'ok'; })")
    s2 = stats(); assert r == 'ok' and s2['serverClaude'] == s1['serverClaude'] and s2['browserClaude'] - s1['browserClaude'] == 1, (s1, s2)
    # letiltás
    pg.click('#b-logout'); login(pg, 'admin'); pg.click('#nav-admin'); pg.wait_for_selector('#users input[data-uk=on]')
    row = pg.locator('#users tr', has_text='hal1'); row.locator('input[data-uk=on]').uncheck(); row.locator('[data-uk=save]').click()
    pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('letiltva') >= 0", timeout=10000)
    # felhasználókezelés: letiltás, jelszó, törlés megerősítéssel
    pg.fill('#u-user', 'hal9'); pg.fill('#u-name', 'H9'); pg.fill('#u-pass', 'jelszo123456'); pg.click('#f-user button[type=submit]')
    pg.wait_for_selector('#users tr:has-text("hal9")')
    r9 = lambda: pg.locator('#users tr', has_text='hal9')
    r9().locator('[data-uk=active]').click(); pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('letiltva') >= 0 && document.querySelector('#users').textContent.indexOf('letiltott') >= 0", timeout=10000)
    assert r9().locator('[data-uk=active]').inner_text() == 'Visszakapcsolás'
    r9().locator('[data-uk=active]').click(); pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('visszakapcsolva') >= 0", timeout=10000)
    assert 'letiltott' not in pg.inner_text('#users')
    REPLY['t'] = 'ujjelszo12345'; r9().locator('[data-uk=pw]').click()
    pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('új jelszó beállítva') >= 0", timeout=10000)
    REPLY['t'] = 'rossz'; r9().locator('[data-uk=del]').click()
    pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('nem egyezik') >= 0", timeout=10000)
    assert r9().count() == 1
    REPLY['t'] = 'hal9'; r9().locator('[data-uk=del]').click()
    pg.wait_for_function("document.getElementById('e-user').textContent.indexOf('hal9 törölve') >= 0", timeout=10000)
    assert r9().count() == 0
    pg.screenshot(path='sk3_kezeles.png', full_page=True)
    pg.click('#b-logout'); login(pg, 'hal2')
    assert pg.is_visible('#keynote') and not pg.is_visible('#keyinfo')
    b.close()
print('errors', errs)
assert not errs
print('E2E SZERVER KULCS OK')
