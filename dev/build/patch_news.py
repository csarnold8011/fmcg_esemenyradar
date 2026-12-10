import sys, os
# A Hírek és szakmai források fület illeszti be a patch_tpl.py után (index-dev.html helyben).
p = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else p
D = os.path.dirname(os.path.abspath(__file__))
s = open(p, encoding='utf-8').read()
def rep(a, b, cnt=1):
    global s
    n = s.count(a); assert n == cnt, (a[:140], n); s = s.replace(a, b)
R = lambda f: open(os.path.join(D, f), encoding='utf-8').read()
rep("</style>", R('news.css') + R('feed.css') + R('sci.css') + "</style>")
rep("""      <button data-tab="radar" class="on">Eseményradar</button>""",
    """      <button data-tab="news">Hírek és szakmai források</button>
      <button data-tab="radar" class="on">Eseményradar</button>""")
rep("\n    <!-- ============ ESEMÉNYRADAR ============ -->", R('news.html').replace('<!--FEED-->', R('feed.html')).replace('<!--SCI-->', R('sci.html')) + "\n    <!-- ============ ESEMÉNYRADAR ============ -->")
rep("""  ['tpl','radar','brief','research','admin','prompts','keys'].forEach(function(x){ show('t-' + x, x === t); });""",
    """  ['tpl','news','radar','brief','research','admin','prompts','keys'].forEach(function(x){ show('t-' + x, x === t); });""")
rep("""  if (t === 'tpl') tplEnter();""", """  if (t === 'tpl') tplEnter();
  if (t === 'news') nwEnter();""")
rep("/* ---------- Admin ---------- */", R('news.js') + R('feed.js') + R('sci.js') + "\n/* ---------- Admin ---------- */")
rep("""    if (S.tab === 'tpl') { TPL.cur = null; TPL.creating = false; tplDirty(false); tplEnter(); }""",
    """    if (S.tab === 'tpl') { TPL.cur = null; TPL.creating = false; tplDirty(false); tplEnter(); }
    if (S.tab === 'news') { NW.sel = null; FD.sel = null; SC.sel = null; SC.terms = {}; SC.log = null; nwEnter(); }""")
open(out, 'w', encoding='utf-8').write(s)
print('news patched ->', out)
