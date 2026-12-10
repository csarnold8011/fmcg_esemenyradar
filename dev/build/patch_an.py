import sys, os, re
# Az Elemzés és a Kutatási terv fület illeszti az index-dev.html-be (a patch_news.py után). Ismételhető: a blokkokat jelölők közt cseréli.
p = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else p
D = os.path.dirname(os.path.abspath(__file__))
R = lambda f: open(os.path.join(D, f), encoding='utf-8').read()
s = open(p, encoding='utf-8').read()
def rep(a, b, cnt=1):
    global s
    n = s.count(a); assert n == cnt, (a[:140], n); s = s.replace(a, b)
def block(name, kind, body):
    if kind == 'html': return '<!-- BEGIN %s -->\n%s\n<!-- END %s -->' % (name, body, name)
    if kind == 'css': return '/* BEGIN %s */\n%s\n/* END %s */' % (name, body, name)
    return '/* BEGIN %s */\n%s\n/* END %s */' % (name, body, name)
BL = {'css': block('AN-CSS', 'css', R('elemzes.css')), 'html': block('AN-HTML', 'html', R('elemzes.html') + '\n' + R('dv.html')), 'js': block('AN-JS', 'js', R('elemzes.js') + '\n' + R('terv.js') + '\n' + R('dv.js'))}
def put(kind, name, anchor, comment):
    global s
    c0, c1 = comment % ('BEGIN ' + name), comment % ('END ' + name)
    i, j = s.find(c0), s.find(c1)
    if i >= 0 and j > i:
        s = s[:i] + BL[kind] + s[j + len(c1):]; print(name, 'cserélve')
    else:
        assert i < 0 and j < 0
        rep(anchor, BL[kind] + '\n' + anchor); print(name, 'beillesztve')
put('css', 'AN-CSS', '</style>', '/* %s */')
put('html', 'AN-HTML', '    <!-- ============ ESEMÉNYRADAR ============ -->', '<!-- %s -->')
put('js', 'AN-JS', '/* ---------- Admin ---------- */', '/* %s */')
if 'data-tab="an"' not in s:
    rep("""      <button data-tab="news">Hírek és szakmai források</button>""",
        """      <button data-tab="news">Hírek és szakmai források</button>
      <button data-tab="an">Elemzés</button>
      <button data-tab="kt">Kutatási terv</button>""")
    rep("['tpl','news','radar',", "['tpl','news','an','kt','radar',")
    rep("  if (t === 'news') nwEnter();", "  if (t === 'news') nwEnter();\n  if (t === 'an') anEnter();\n  if (t === 'kt') ktEnter();")
    sw = "if (S.tab === 'news') { NW.sel = null; FD.sel = null; SC.sel = null; SC.terms = {}; SC.log = null; nwEnter(); }"
    rep(sw, sw + "\n    if (S.tab === 'an') { AN.cur = null; AN.data = null; AN.list = []; FLT = {}; anEnter(); }\n    if (S.tab === 'kt') { KT.cur = null; KT.data = null; KT.list = []; KT.run = {}; KT.err = {}; FLT = {}; ktEnter(); }")
if 'data-tab="dv"' not in s:
    rep("""      <button data-tab="an">Elemzés</button>""", """      <button data-tab="dv">Mélyfúrás</button>
      <button data-tab="an">Elemzés</button>""")
    rep("['tpl','news','an','kt',", "['tpl','news','dv','an','kt',")
    rep("  if (t === 'an') anEnter();", "  if (t === 'dv') dvEnter();\n  if (t === 'an') anEnter();")
    sw = "    if (S.tab === 'an') {"
    rep(sw, "    if (S.tab === 'dv') { DV.cur = null; DV.data = null; DV.list = []; DV.sel = {}; FLT = {}; dvEnter(); }\n" + sw)
open(out, 'w', encoding='utf-8').write(s)
print('an/kt/dv patched ->', out)
