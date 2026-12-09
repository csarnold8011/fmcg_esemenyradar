import sys, os
p = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else p
D = os.path.dirname(os.path.abspath(__file__))
s = open(p, encoding='utf-8').read()
def rep(a, b, cnt=1):
    global s
    n = s.count(a); assert n == cnt, (a[:140], n); s = s.replace(a, b)
R = lambda f: open(os.path.join(D, f), encoding='utf-8').read()
rep("</style>", R('tpl.css') + "</style>")
rep("""      <button data-tab="radar" class="on">Eseményradar</button>""",
    """      <button data-tab="tpl">Kiinduló sablon</button>
      <button data-tab="radar" class="on">Eseményradar</button>""")
rep("\n    <!-- ============ ESEMÉNYRADAR ============ -->", R('tpl.html') + "\n    <!-- ============ ESEMÉNYRADAR ============ -->")
rep('\n<div id="dd-modal" class="modal ddm hidden"', '\n' + R('tpl_modal.html') + '<div id="dd-modal" class="modal ddm hidden"')
rep("""  ['radar','brief','research','admin','prompts','keys'].forEach(function(x){ show('t-' + x, x === t); });""",
    """  ['tpl','radar','brief','research','admin','prompts','keys'].forEach(function(x){ show('t-' + x, x === t); });""")
rep("""  if (t === 'keys') keysRender();""", """  if (t === 'keys') keysRender();
  if (t === 'tpl') tplEnter();""")
rep("/* ---------- Admin ---------- */", R('tpl.js') + "\n/* ---------- Admin ---------- */")
rep("""    if (S.tab === 'research') { rbRender(); rbLoadList(); }
  });""", """    if (S.tab === 'research') { rbRender(); rbLoadList(); }
    if (S.tab === 'tpl') { TPL.cur = null; TPL.creating = false; tplDirty(false); tplEnter(); }
  });""")
rep("1.5 TESZT</span>", "2.0 TESZT</span>")
open(out, 'w', encoding='utf-8').write(s)
print('tpl patched ->', out)
