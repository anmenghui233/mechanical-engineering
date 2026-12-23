/* ==========================================================================
   机械工程题库 · 刷题网站 前端逻辑（原生 JS，无依赖）
   ========================================================================== */
(function () {
  'use strict';

  var BANK = window.ME_BANK;
  var META = BANK.meta;
  var QS = BANK.questions;
  var N = QS.length;

  var BY_ID = {};
  QS.forEach(function (q) { BY_ID[q.id] = q; });

  var CH = {};
  META.chapters.forEach(function (c) { CH[c.id] = c; });

  var SECQ = {};
  META.chapters.forEach(function (c) { SECQ[c.id] = []; });
  QS.forEach(function (q) { if (!SECQ[q.sec]) SECQ[q.sec] = []; SECQ[q.sec].push(q.id); });

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var KINDLABEL = { single: '单选', multi: '多选', judge: '判断', fill: '填空', match: '匹配' };

  var STORE_KEY = 'me_exam_bank_state_v1';
  var app = document.getElementById('app');
  var overlay = document.getElementById('overlay-root');
  var toastRoot = document.getElementById('toast-root');

  // ---------------------------------------------------------------- 状态
  function defaultState() {
    return { ans: {}, fav: [], last: null, set: { autoNext: false }, theme: 'light' };
  }

  function loadState() {
    var s = defaultState();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          s = Object.assign(s, o);
          s.ans = s.ans || {};
          s.fav = Array.isArray(s.fav) ? s.fav : [];
          s.set = Object.assign({ autoNext: false }, s.set || {});
        }
      }
    } catch (e) {}
    return s;
  }

  var S = loadState();

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', S.theme === 'dark' ? 'dark' : 'light');
  }

  // ---------------------------------------------------------------- 工具
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function trunc(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var st = {};
    a.forEach(function (x) { st[x] = 1; });
    return b.every(function (x) { return st[x]; });
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(function () { el.remove(); }, 2000);
  }
  function hasAns(q) { return q.ok !== false; }

  // ---------------------------------------------------------------- 统计
  function overall() {
    var done = 0, ok = 0;
    for (var i = 0; i < QS.length; i++) {
      var a = S.ans[QS[i].id];
      if (a) { done++; if (a.ok) ok++; }
    }
    return { done: done, ok: ok, wrong: done - ok, acc: done ? Math.round(ok * 100 / done) : 0 };
  }
  function secStat(sec) {
    var ids = SECQ[sec] || [];
    var done = 0, ok = 0;
    for (var i = 0; i < ids.length; i++) {
      var a = S.ans[ids[i]];
      if (a) { done++; if (a.ok) ok++; }
    }
    return { total: ids.length, done: done, ok: ok, wrong: done - ok, acc: done ? Math.round(ok * 100 / done) : 0 };
  }

  // ---------------------------------------------------------------- 路由
  function route() {
    var h = (location.hash || '').replace(/^#/, '') || '/';
    var qi = h.indexOf('?');
    var path = qi >= 0 ? h.slice(0, qi) : h;
    var p = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
    var parts = path.split('/').filter(Boolean);
    if (!parts.length) return { view: 'home' };
    if (parts[0] === 'practice' && parts[1]) {
      return {
        view: 'practice',
        sec: decodeURIComponent(parts[1]),
        qid: p.get('qid') ? Number(p.get('qid')) : null,
        mode: p.get('mode') || 'all'
      };
    }
    if (parts[0] === 'wrong') return { view: 'wrong' };
    if (parts[0] === 'fav') return { view: 'fav' };
    if (parts[0] === 'search') return { view: 'search', q: p.get('q') || '' };
    return { view: 'home' };
  }

  function setNav(view) {
    document.querySelectorAll('.nav a').forEach(function (a) {
      var n = a.getAttribute('data-nav');
      var on = (n === view) || (view === 'practice' && n === 'home');
      a.classList.toggle('active', on);
    });
  }

  function updateBadges() {
    var wrong = 0;
    for (var id in S.ans) if (S.ans[id] && !S.ans[id].ok) wrong++;
    var wb = document.getElementById('nav-wrong-count');
    if (wb) wb.textContent = wrong ? String(wrong) : '';
    var fb = document.getElementById('nav-fav-count');
    if (fb) fb.textContent = S.fav.length ? String(S.fav.length) : '';
  }

  // ---------------------------------------------------------------- 练习上下文 / 列表缓存
  var cur = null;               // {sec, mode, ids, idx, qid}
  var scratch = { qid: null, sel: {}, match: [], text: '' };
  var peek = {};                // qid -> 1
  var lastListKey = null;
  var lastList = null;

  function buildList(sec, mode) {
    var ids;
    if (sec === 'random') {
      try { ids = JSON.parse(sessionStorage.getItem('me_rand') || '[]'); } catch (e) { ids = []; }
    } else {
      ids = (SECQ[sec] || []).slice();
    }
    if (mode === 'wrong') ids = ids.filter(function (id) { return S.ans[id] && !S.ans[id].ok; });
    else if (mode === 'todo') ids = ids.filter(function (id) { return !S.ans[id]; });
    else if (mode === 'fav') ids = ids.filter(function (id) { return S.fav.indexOf(id) >= 0; });
    return ids;
  }

  function getList(r) {
    var key = r.sec + '|' + r.mode;
    if (lastListKey !== key) { lastListKey = key; lastList = buildList(r.sec, r.mode); }
    return lastList;
  }

  function secName(sec) {
    if (sec === 'random') return '随机练习';
    return CH[sec] ? CH[sec].name : sec;
  }

  function practiceUrl(sec, qid, mode) {
    var u = '#/practice/' + encodeURIComponent(sec) + (qid != null ? '?qid=' + qid : '');
    if (mode && mode !== 'all') u += (u.indexOf('?') >= 0 ? '&' : '?') + 'mode=' + mode;
    return u;
  }

  // ---------------------------------------------------------------- 渲染入口
  function render(scrollTop) {
    var r = route();
    setNav(r.view);
    updateBadges();
    if (r.view !== 'practice') { lastListKey = null; lastList = null; }

    if (r.view === 'home') {
      app.innerHTML = homeHTML();
    } else if (r.view === 'practice') {
      app.innerHTML = practiceHTML(r);
    } else if (r.view === 'wrong') {
      app.innerHTML = wrongHTML();
    } else if (r.view === 'fav') {
      app.innerHTML = favHTML();
    } else if (r.view === 'search') {
      app.innerHTML = searchHTML(r);
    }
    if (scrollTop) window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- 首页
  function heroSVG() {
    return '<svg viewBox="0 0 560 400" role="img" aria-label="三视图示意">' +
      '<g transform="rotate(-2.5 280 200)"><path d="M58 34 L506 22 L532 342 L72 366 Z" fill="var(--p1)"/></g>' +
      '<circle cx="478" cy="70" r="40" fill="var(--p0)"/>' +
      '<path d="M40 318 L108 274 L142 356 Z" fill="var(--olive)" opacity=".75"/>' +
      '<g transform="rotate(1.2 280 200)">' +
      '<rect x="84" y="52" width="396" height="296" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.6"/>' +
      '<path d="M124 116 H274 V160 H200 V204 H124 Z" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.6"/>' +
      '<line x1="200" y1="116" x2="200" y2="204" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="6 5"/>' +
      '<rect x="124" y="252" width="150" height="48" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.6"/>' +
      '<line x1="200" y1="252" x2="200" y2="300" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="6 5"/>' +
      '<rect x="330" y="116" width="90" height="88" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.6"/>' +
      '<line x1="330" y1="160" x2="420" y2="160" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="6 5"/>' +
      '<text x="199" y="98" text-anchor="middle" font-size="15" fill="var(--ink)">主视图</text>' +
      '<text x="199" y="332" text-anchor="middle" font-size="15" fill="var(--ink)">俯视图</text>' +
      '<text x="375" y="98" text-anchor="middle" font-size="15" fill="var(--ink)">左视图</text>' +
      '</g>' +
    '</svg>';
  }

  function homeHTML() {
    var st = overall();
    var wrongN = st.wrong;
    var favN = S.fav.length;

    var resumeHref = '#/practice/single';
    var resumeLabel = '从第 1 章开始';
    if (S.last && S.last.sec && CH[S.last.sec]) {
      var list = SECQ[S.last.sec] || [];
      if (list.indexOf(S.last.qid) >= 0) {
        resumeHref = practiceUrl(S.last.sec, S.last.qid, 'all');
        resumeLabel = '继续刷题';
      }
    }

    // 目录：每章最近 5 题的记录 → 圆点（绿=答对，陶土=答错，空心=未做）
    var tocHTML = META.chapters.map(function (c, i) {
      var s = secStat(c.id);
      var ids = SECQ[c.id] || [];
      var recent = [];
      for (var k = 0; k < ids.length; k++) {
        var a = S.ans[ids[k]];
        if (a) recent.push({ ok: a.ok, t: a.t || 0 });
      }
      recent.sort(function (x, y) { return y.t - x.t; });
      recent = recent.slice(0, 5);
      var dots = '';
      for (var d = 0; d < 5; d++) {
        dots += d < recent.length
          ? '<i class="' + (recent[d].ok ? 'ok' : 'no') + '"></i>'
          : '<i></i>';
      }
      return '<li>' +
        '<span class="num">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span>' +
        '<a href="#/practice/' + c.id + '">' + esc(c.name) + '</a>' +
        '<span class="dots" aria-hidden="true">' + dots + '</span>' +
        '<span class="small soft">' + esc(c.desc) + ' · 共 ' + c.count + ' 题 · 已练 ' + s.done +
          (s.done ? ' · 正确率 ' + s.acc + '%' : '') + '</span>' +
      '</li>';
    }).join('');

    return '' +
    '<section class="wrap hero">' +
      '<div>' +
        '<p class="small soft" style="letter-spacing:.04em">机械工程基础 · 全题库 ' + META.total + ' 题</p>' +
        '<h1><span>机械工程</span><span>题库</span></h1>' +
        '<p>制图基础、投影、组合体、轴测图、机件表达、机械原理…… 1005 道题，含答案、知识点详解与配图。先做题，看详解，错题自动收进错题本。</p>' +
        '<div class="acts">' +
          '<a class="btn main" href="' + resumeHref + '">' + resumeLabel + '</a>' +
          '<button class="btn" type="button" data-act="random-quiz">随机 20 题</button>' +
        '</div>' +
        '<p class="small soft" style="margin-top:16px">已练 ' + st.done + ' / ' + N +
          ' · 正确率 ' + (st.done ? st.acc + '%' : '—') +
          ' · 错题 ' + wrongN + ' · 收藏 ' + favN + '</p>' +
      '</div>' +
      '<figure class="hero-fig">' + heroSVG() +
        '<figcaption class="small soft">长对正 · 高平齐 · 宽相等 —— 三视图的投影规律。</figcaption>' +
      '</figure>' +
    '</section>' +

    '<div class="layers"><div class="wrap">' +
      '<a href="#/practice/single"><h2>刷题层</h2><p>六个章节，逐题作答。单选、判断点击即判，多选先勾选再提交。</p></a>' +
      '<a href="#/wrong"><h2>回顾层</h2><p>错题自动进错题本，好题可以收藏。每题都附知识点详解。</p></a>' +
      '<a href="#/search"><h2>检索层</h2><p>按题干、选项、题号或题目 ID 搜题；也可以从全题库随机抽 20 题。</p></a>' +
    '</div></div>' +

    '<div class="wrap toc">' +
      '<h2>目录</h2>' +
      '<p class="soft small">圆点是练习记录：绿色答对，陶土色答错，空心还没做。</p>' +
      '<ol>' + tocHTML + '</ol>' +
    '</div>' +

    '<div class="wrap papers-wrap">' +
      '<div class="papers">' +
        '<div class="paper" style="--pc:var(--p0)">' +
          '<h2>错题本</h2>' +
          '<p class="big">' + wrongN + '</p>' +
          '<p>答错的题会自动收进来，随时回看。</p>' +
          '<a class="btn" href="#/wrong">打开错题本</a>' +
        '</div>' +
        '<div class="paper" style="--pc:var(--p1)">' +
          '<h2>收藏夹</h2>' +
          '<p class="big">' + favN + '</p>' +
          '<p>按 F 或点 ★ 收藏，把好题留在这里。</p>' +
          '<a class="btn" href="#/fav">打开收藏夹</a>' +
        '</div>' +
        '<div class="paper" style="--pc:var(--p2)">' +
          '<h2>随机 20 题</h2>' +
          '<p class="big">20</p>' +
          '<p>从全题库随机抽 20 题，来一轮快问快答。</p>' +
          '<button class="btn" type="button" data-act="random-quiz">抽一组</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="wrap small soft" style="padding-block:0 64px">' +
      '<p>快捷键：<span class="kbd">←</span> <span class="kbd">→</span> 翻题 · <span class="kbd">A</span>–<span class="kbd">E</span> 选选项 · ' +
      '<span class="kbd">Enter</span> 提交 / 下一题 · <span class="kbd">F</span> 收藏 · <span class="kbd">S</span> 看答案 · <span class="kbd">P</span> 题卡。</p>' +
    '</div>';
  }

  // ---------------------------------------------------------------- 刷题页
  function emptyPractice(r) {
    var what = r.mode === 'wrong' ? '错题本' : r.mode === 'todo' ? '未做的题' : r.mode === 'fav' ? '收藏' : '题目';
    return '<div class="wrap">' +
      '<div class="empty-state">' +
        '<h2>这里还没有题目</h2>' +
        '<p>' + (r.sec === 'random' ? '随机练习列表已失效，请回到首页重新抽取。' : '当前「' + what + '」列表为空。') + '</p>' +
        (r.sec === 'random' ? '' : '<a class="btn btn-primary" href="#/practice/' + r.sec + '">回到本章全部题目</a> ') +
        '<a class="btn btn-ghost" href="#/">返回首页</a>' +
      '</div>' +
    '</div>';
  }

  function practiceHTML(r) {
    var ids = getList(r);
    if (!ids.length) { cur = null; return emptyPractice(r); }

    var idx = -1;
    if (r.qid != null) idx = ids.indexOf(r.qid);
    if (idx < 0 && S.last && S.last.sec === r.sec) idx = ids.indexOf(S.last.qid);
    if (idx < 0) {
      idx = -1;
      for (var k = 0; k < ids.length; k++) { if (!S.ans[ids[k]]) { idx = k; break; } }
      if (idx < 0) idx = 0;
    }

    var qid = ids[idx];
    var q = BY_ID[qid];
    if (!q) { return emptyPractice(r); }

    cur = { sec: r.sec, mode: r.mode, ids: ids, idx: idx, qid: qid };

    if (r.sec !== 'random') {
      S.last = { sec: r.sec, qid: qid };
      save();
    }

    if (scratch.qid !== qid) {
      scratch = { qid: qid, sel: {}, match: [], text: '' };
      if (q.k === 'match') {
        scratch.match = (q.m || []).map(function () { return ''; });
      }
    }

    var rec = S.ans[qid] || null;
    var answered = !!rec;
    var peeked = !!peek[qid];
    var isFav = S.fav.indexOf(qid) >= 0;
    var noAns = q.ok === false;

    var modeName = r.mode === 'wrong' ? '错题' : r.mode === 'todo' ? '未做' : r.mode === 'fav' ? '收藏' : '';
    var hasAnyOpt = (q.o || []).some(function (o) { return o.t || o.i; });

    var sideHTML = META.chapters.map(function (c) {
      return '<a href="#/practice/' + c.id + '"' + (c.id === r.sec ? ' aria-current="page"' : '') + '>' + esc(c.name) + '</a>';
    }).join('');
    var h = '<div class="wrap cols"><nav class="side" aria-label="章节">' + sideHTML + '</nav><div class="pmain">';
    h += '<div class="ptop">' +
      '<a class="backlink" href="#/">← 首页</a>' +
      '<div class="ptitle">' + esc(secName(r.sec)) +
        (modeName ? ' <span class="psub">· ' + modeName + '</span>' : '') +
      '</div>' +
      '<span class="ppos">' + (idx + 1) + ' / ' + ids.length + '</span>' +
      '<div class="pacts">' +
        ((q.k === 'single' || q.k === 'multi' || q.k === 'judge') ?
          '<button class="iconbtn auto-toggle' + (S.set.autoNext ? ' on' : '') + '" type="button" data-act="auto-next" aria-pressed="' + (S.set.autoNext ? 'true' : 'false') + '" title="答对后自动进入下一题">自动下一题</button>' : '') +
        '<button class="iconbtn' + (isFav ? ' on' : '') + '" type="button" data-act="toggle-fav" title="收藏 (F)" aria-label="收藏">★</button>' +
        '<button class="iconbtn" type="button" data-act="palette" title="题卡 (P)" aria-label="题卡">▦</button>' +
        '<button class="iconbtn" type="button" data-act="settings" title="设置" aria-label="设置">⚙</button>' +
      '</div>' +
    '</div>';

    h += '<div class="pline"><i style="width:' + ((idx + 1) / ids.length * 100) + '%"></i></div>';

    h += '<article class="qcard" data-qid="' + q.id + '">';
    h += '<div class="qmeta">' +
      '<span class="qno">第 ' + q.no + ' 题</span>' +
      '<span class="badge k-' + q.k + '">' + (KINDLABEL[q.k] || q.k) + '</span>' +
      '<span class="qid">ID ' + q.id + '</span>' +
      (answered ? (rec.ok ? '<span class="qflag ok">✓ 已答对</span>' : '<span class="qflag bad">✗ 答错过</span>') : '') +
    '</div>';

    h += '<div class="qstem">' + esc(q.s) + '</div>';

    if (q.si) {
      h += '<figure class="qimg"><img src="/mechanical-engineering/assets/img/' + q.si + '" alt="题目配图" data-zoom="' + q.si + '" loading="lazy"></figure>';
    }

    // 无答案提示
    if (noAns) {
      h += '<div class="notice">⚠️ 原 PDF 题库未给出这道题的答案' +
        (hasAnyOpt ? '，本题无法判分，仅可浏览题目。' : '，且该题的选项图片在原 PDF 中缺失，无法作答。') +
      '</div>';
    }

    if (q.k === 'single' || q.k === 'multi' || q.k === 'judge') {
      if (hasAnyOpt) h += optionsHTML(q, rec, answered);
      else h += '<div class="notice">⚠️ 该题的选项图片在原 PDF 中缺失，无法作答。</div>';
      if (q.k === 'multi' && !answered && hasAns(q)) {
        h += '<div class="submitrow">' +
          '<button class="btn btn-primary" type="button" data-act="submit-multi"' +
            (Object.keys(scratch.sel).length ? '' : ' disabled') + '>提交答案' +
            (Object.keys(scratch.sel).length ? '（已选 ' + Object.keys(scratch.sel).length + '）' : '') +
          '</button>' +
          '<span class="psub">' + ((q.a && q.a.length === 1) ? '多选题（不定项）：本题只有 1 个正确答案，勾选后提交即可。' : '多选题：先勾选所有正确选项，再提交。') + '</span>' +
        '</div>';
      }
    } else if (q.k === 'fill') {
      h += fillHTML(q, rec, answered);
    } else if (q.k === 'match') {
      h += matchHTML(q, rec, answered);
    }

    if (answered) { h += feedbackHTML(q, rec); }
    else if (peeked) { h += peekHTML(q); }

    h += '<div class="pfoot">' +
      '<button class="btn btn-ghost" type="button" data-act="prev"' + (idx <= 0 ? ' disabled' : '') + '>← 上一题</button>' +
      '<div style="display:flex;gap:8px">' +
        (!answered && hasAns(q) ? '<button class="btn btn-ghost btn-sm" type="button" data-act="peek">' + (peeked ? '隐藏答案' : '显示答案') + '</button>' : '') +
        (answered ? '<button class="btn btn-ghost btn-sm" type="button" data-act="redo">重做</button>' : '') +
      '</div>' +
      '<button class="btn btn-primary" type="button" data-act="next"' + (idx >= ids.length - 1 ? ' disabled' : '') + '>下一题 →</button>' +
    '</div>';

    h += '<div class="keyhint"><span class="kbd">←</span> <span class="kbd">→</span> 翻题 · <span class="kbd">A</span>–<span class="kbd">E</span> 选项 · <span class="kbd">Enter</span> 提交/下一题 · <span class="kbd">F</span> 收藏 · <span class="kbd">S</span> 看答案 · <span class="kbd">P</span> 题卡</div>';

    h += '</article></div></div>';
    return h;
  }

  function optionsHTML(q, rec, answered) {
    var correct = {};
    (q.a || []).forEach(function (i) { correct[i] = 1; });
    var chosen = {};
    var locked = answered;
    if (answered) rec.a.forEach(function (i) { chosen[i] = 1; });
    else if (q.k === 'multi') Object.keys(scratch.sel).forEach(function (k) { chosen[k] = 1; });

    var out = '<div class="opts">';
    q.o.forEach(function (o, i) {
      var cls = 'opt';
      if (answered) {
        if (correct[i]) cls += ' correct';
        else if (chosen[i]) cls += ' wrong';
        if (correct[i] && chosen[i]) cls += ' sel';
        cls += ' locked';
      } else if (q.k === 'multi' && chosen[i]) {
        cls += ' sel';
      }
      var body;
      if (o.i) {
        body = '<img src="/mechanical-engineering/assets/img/' + o.i + '" alt="选项 ' + LETTERS[i] + '" loading="lazy">' +
          '<span class="zoomlink" data-zoom="' + o.i + '">⤢ 查看大图</span>';
      } else if (o.t) {
        body = '<span class="opt-text">' + esc(o.t) + '</span>';
      } else {
        body = '<span class="opt-text" style="color:var(--muted)">（选项图片缺失）</span>';
      }
      out += '<button type="button" class="' + cls + '" data-act="opt" data-idx="' + i + '">' +
        '<span class="opt-key">' + LETTERS[i] + '</span>' +
        '<span class="opt-body">' + body + '</span>' +
      '</button>';
    });
    out += '</div>';
    return out;
  }

  function fillHTML(q, rec, answered) {
    var val;
    if (answered) val = (typeof rec.a === 'string') ? rec.a : '';
    else val = scratch.text || '';
    var h = '<div class="fillrow">' +
      '<input class="fill-input" id="fill-input" type="text" autocomplete="off" ' +
        'placeholder="输入你的答案" value="' + esc(val) + '"' + (answered ? ' disabled' : '') + '>' +
    '</div>';
    if (!answered && hasAns(q)) {
      h += '<div class="submitrow">' +
        '<button class="btn btn-primary" type="button" data-act="submit-fill">提交答案</button>' +
      '</div>';
    }
    return h;
  }

  function matchHTML(q, rec, answered) {
    var vals = answered ? (rec.a || []) : (scratch.match || []);
    var h = '<div class="matchtable">' +
      '<div class="matchrow head"><span>尺寸</span><span>你的选择</span><span>正确答案</span></div>';
    (q.m || []).forEach(function (it, i) {
      var v = vals[i] || '';
      var correct = it[1];
      var sel;
      if (answered) {
        sel = '<span class="' + (v === correct ? 'mok' : 'mbad') + '">' + esc(v || '未选') + '</span>';
      } else {
        sel = '<select data-match="' + i + '">' +
          '<option value=""' + (v === '' ? ' selected' : '') + '>请选择…</option>' +
          '<option value="合理"' + (v === '合理' ? ' selected' : '') + '>合理</option>' +
          '<option value="不合理"' + (v === '不合理' ? ' selected' : '') + '>不合理</option>' +
        '</select>';
      }
      h += '<div class="matchrow"><span>' + esc(it[0]) + '</span>' + sel +
        '<span>' + (answered ? esc(correct) : '—') + '</span></div>';
    });
    h += '</div>';
    if (!answered) {
      h += '<div class="submitrow"><button class="btn btn-primary" type="button" data-act="submit-match">提交答案</button></div>';
    }
    return h;
  }

  function answerChips(q) {
    if (q.k === 'single' || q.k === 'multi') {
      if (!q.a) return '—';
      return q.a.map(function (i) {
        var t = q.o[i] && q.o[i].t ? q.o[i].t : '';
        return '<span class="ans-chip">' + LETTERS[i] + (t ? ' · ' + esc(trunc(t, 26)) : '') + '</span>';
      }).join('');
    }
    if (q.k === 'judge') {
      if (!q.a) return '—';
      return '<span class="ans-chip">' + esc(q.o[q.a[0]].t) + '</span>';
    }
    if (q.k === 'fill') return '<span class="ans-chip">' + esc(q.a) + '</span>';
    return '—';
  }

  function myChips(q, rec) {
    if (q.k === 'single' || q.k === 'multi') {
      return rec.a.map(function (i) {
        return '<span class="ans-chip">' + LETTERS[i] + '</span>';
      }).join('');
    }
    if (q.k === 'judge') return '<span class="ans-chip">' + esc(q.o[rec.a[0]].t) + '</span>';
    if (q.k === 'fill') return '<span class="ans-chip">' + esc(rec.a) + '</span>';
    return '';
  }

  function explainHTML(q) {
    if (!q.e && !(q.ei && q.ei.length)) return '';
    var h = '<div class="explain"><div class="explain-title">💡 知识点详解</div>';
    if (q.e) h += '<div class="explain-body">' + esc(q.e) + '</div>';
    if (q.ei && q.ei.length) {
      h += '<div class="eximg">' + q.ei.map(function (f) {
        return '<img src="/mechanical-engineering/assets/img/' + f + '" alt="详解配图" data-zoom="' + f + '" loading="lazy">';
      }).join('') + '</div>';
    }
    h += '</div>';
    return h;
  }

  function feedbackHTML(q, rec) {
    var ok = !!rec.ok;
    var h = '<div class="fb ' + (ok ? 'ok' : 'bad') + '">' +
      '<div class="fb-head">' + (ok ? '✅ 回答正确' : '❌ 回答错误') + '</div>' +
      '<div class="fb-ans"><b>正确答案：</b>' + answerChips(q) + '</div>';
    if (!ok) {
      h += '<div class="fb-mine">你的答案：' + (myChips(q, rec) || '—') + '</div>';
    }
    h += '</div>';
    h += explainHTML(q);
    return h;
  }

  function peekHTML(q) {
    var h = '<div class="fb">' +
      '<div class="fb-head">🔍 已查看答案（未计入成绩）</div>' +
      '<div class="fb-ans"><b>正确答案：</b>' + answerChips(q) + '</div>' +
    '</div>';
    h += explainHTML(q);
    return h;
  }

  // ---------------------------------------------------------------- 作答
  function submitChoice(selArr) {
    if (!cur) return;
    var q = BY_ID[cur.qid];
    if (!q || !hasAns(q)) return;
    if (S.ans[q.id]) return;

    var ans = q.a || [];
    var ok;
    if (q.k === 'multi') ok = sameSet(ans, selArr);
    else ok = selArr.length === 1 && ans.length === 1 && selArr[0] === ans[0];

    S.ans[q.id] = { a: selArr.slice(), ok: ok, t: Date.now() };
    save();
    render(false);
    if (ok && S.set.autoNext && cur && cur.idx < cur.ids.length - 1) {
      setTimeout(function () { goSibling(1); }, 650);
    }
  }

  function onOpt(i) {
    if (!cur) return;
    var q = BY_ID[cur.qid];
    if (!q) return;
    if (S.ans[q.id]) return;
    if (!hasAns(q)) { toast('本题在原 PDF 中未给出答案，无法判分'); return; }

    if (q.k === 'multi') {
      if (scratch.sel[i]) delete scratch.sel[i]; else scratch.sel[i] = 1;
      render(false);
      return;
    }
    submitChoice([i]);
  }

  function submitMulti() {
    if (!cur) return;
    var sel = Object.keys(scratch.sel).map(Number).sort(function (a, b) { return a - b; });
    if (!sel.length) { toast('请先选择至少一个选项'); return; }
    submitChoice(sel);
  }

  function normStr(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').replace(/，/g, ',').toLowerCase();
  }

  function submitFill() {
    if (!cur) return;
    var q = BY_ID[cur.qid];
    var input = document.getElementById('fill-input');
    var v = input ? input.value : '';
    if (!String(v).trim()) { toast('请先输入答案'); return; }
    var ok = normStr(v) === normStr(q.a);
    S.ans[q.id] = { a: String(v).trim(), ok: ok, t: Date.now() };
    save();
    render(false);
    if (ok && S.set.autoNext && cur && cur.idx < cur.ids.length - 1) {
      setTimeout(function () { goSibling(1); }, 650);
    }
  }

  function submitMatch() {
    if (!cur) return;
    var q = BY_ID[cur.qid];
    var vals = (q.m || []).map(function (it, i) { return scratch.match[i] || ''; });
    if (vals.some(function (v) { return !v; })) { toast('还有未选择的项'); return; }
    var ok = vals.every(function (v, i) { return v === q.m[i][1]; });
    S.ans[q.id] = { a: vals, ok: ok, t: Date.now() };
    save();
    render(false);
  }

  function redoQuestion() {
    if (!cur) return;
    delete S.ans[cur.qid];
    delete peek[cur.qid];
    scratch = { qid: null, sel: {}, match: [], text: '' };
    save();
    render(false);
  }

  // ---------------------------------------------------------------- 导航
  function goSibling(dir) {
    if (!cur) return;
    var i = cur.idx + dir;
    if (i < 0 || i >= cur.ids.length) return;
    location.hash = practiceUrl(cur.sec, cur.ids[i], cur.mode);
  }

  function jumpTo(qid) {
    if (!cur) return;
    if (cur.ids.indexOf(qid) < 0) return;
    closeOverlay();
    location.hash = practiceUrl(cur.sec, qid, cur.mode);
  }

  function toggleFav() {
    if (!cur) return;
    var qid = cur.qid;
    var i = S.fav.indexOf(qid);
    if (i >= 0) { S.fav.splice(i, 1); toast('已取消收藏'); }
    else { S.fav.push(qid); toast('已收藏 ★'); }
    save();
    render(false);
  }

  function togglePeek() {
    if (!cur) return;
    if (peek[cur.qid]) delete peek[cur.qid]; else peek[cur.qid] = 1;
    render(false);
  }

  function startRandomQuiz(n) {
    var pool = QS.map(function (q) { return q.id; });
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    var sel = pool.slice(0, Math.min(n, pool.length));
    try { sessionStorage.setItem('me_rand', JSON.stringify(sel)); } catch (e) {}
    lastListKey = null; lastList = null;
    location.hash = '#/practice/random';
  }

  // ---------------------------------------------------------------- 弹层
  function closeOverlay() { overlay.innerHTML = ''; }

  function openPalette() {
    if (!cur) return;
    var items = cur.ids.map(function (id, i) {
      var a = S.ans[id];
      var cls = 'pitem';
      if (a) cls += a.ok ? ' ok' : ' bad';
      if (i === cur.idx) cls += ' cur';
      return '<button class="' + cls + '" type="button" data-act="jump" data-qid="' + id + '" title="第 ' + BY_ID[id].no + ' 题">' + (i + 1) + '</button>';
    }).join('');
    overlay.innerHTML = '<div class="modal-back">' +
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<div class="modal-head"><h3>题卡 · ' + esc(secName(cur.sec)) + '</h3>' +
          '<button class="iconbtn" type="button" data-act="close-overlay" aria-label="关闭">✕</button></div>' +
        '<div class="modal-body">' +
          '<div class="palette-legend">' +
            '<span><i class="dot-ok"></i>答对</span>' +
            '<span><i class="dot-bad"></i>答错</span>' +
            '<span><i class="dot-none"></i>未做</span>' +
            '<span>点击题号跳转</span>' +
          '</div>' +
          '<div class="palette-grid">' + items + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function openSettings() {
    if (!cur) return;
    overlay.innerHTML = '<div class="modal-back">' +
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<div class="modal-head"><h3>设置</h3>' +
          '<button class="iconbtn" type="button" data-act="close-overlay" aria-label="关闭">✕</button></div>' +
        '<div class="modal-body">' +
          '<div class="setting-row">' +
            '<div><div>答对后自动下一题</div><div class="setting-desc">答对后约 0.6 秒自动切换到下一题</div></div>' +
            '<label class="switch"><input type="checkbox" data-setting="autoNext"' + (S.set.autoNext ? ' checked' : '') + '><span></span></label>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div><div>清空当前章节进度</div><div class="setting-desc">删除「' + esc(secName(cur.sec)) + '」的答题记录</div></div>' +
            '<button class="btn btn-sm btn-danger" type="button" data-act="reset-sec">清空本章</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div><div>清空全部学习进度</div><div class="setting-desc">删除所有已答记录、错题与收藏（不可恢复）</div></div>' +
            '<button class="btn btn-sm btn-danger" type="button" data-act="reset-all">全部清空</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function openLightbox(name) {
    overlay.innerHTML = '<div class="lightbox"><img src="/mechanical-engineering/assets/img/' + name + '" alt=""></div>';
  }

  // ---------------------------------------------------------------- 错题本 / 收藏
  function wrongHTML() {
    var ids = [];
    QS.forEach(function (q) { if (S.ans[q.id] && !S.ans[q.id].ok) ids.push(q.id); });
    var head = '<div class="pagehead"><div><h1>错题本</h1><p>共 ' + ids.length + ' 道错题 · 答错的题会自动收进来</p></div>' +
      (ids.length ? '<div class="phead-act"><button class="btn btn-sm btn-danger" type="button" data-act="clear-wrong">清空错题</button></div>' : '') +
      '</div>';

    if (!ids.length) {
      return '<div class="page">' + head +
        '<div class="empty-state"><h2>还没有错题</h2><p>答题时答错的题目会自动收进这里，可以随时回来再做。</p>' +
        '<a class="btn btn-primary" href="#/practice/single">去刷题 →</a></div></div>';
    }

    var list = ids.map(function (id) {
      var q = BY_ID[id];
      var rec = S.ans[id];
      return '<a class="litem" href="' + practiceUrl(q.sec, q.id, 'all') + '">' +
        '<div class="litem-head">' +
          '<span class="litem-no">第 ' + q.no + ' 题</span>' +
          '<span class="badge k-' + q.k + '">' + (KINDLABEL[q.k] || q.k) + '</span>' +
          '<span>' + esc(secName(q.sec)) + '</span>' +
          '<span>ID ' + q.id + '</span>' +
        '</div>' +
        '<div class="litem-stem">' + esc(trunc(q.s, 96)) + '</div>' +
        '<div class="litem-meta"><span class="my">你的答案：' + esc(myBrief(q, rec)) + '</span> · ' +
          '<span class="right">正确答案：' + esc(answerBrief(q)) + '</span></div>' +
      '</a>';
    }).join('');

    return '<div class="page">' + head + '<div class="list">' + list + '</div></div>';
  }

  function favHTML() {
    var ids = S.fav.filter(function (id) { return !!BY_ID[id]; });
    var head = '<div class="pagehead"><div><h1>收藏夹</h1><p>共 ' + ids.length + ' 道收藏</p></div>' +
      (ids.length ? '<div class="phead-act"><button class="btn btn-sm btn-ghost" type="button" data-act="clear-fav">清空收藏</button></div>' : '') +
      '</div>';

    if (!ids.length) {
      return '<div class="page">' + head +
        '<div class="empty-state"><h2>还没有收藏</h2><p>刷题时按 <span class="kbd">F</span> 或点右上角 ★，就能把题目收藏到这里。</p>' +
        '<a class="btn btn-primary" href="#/practice/single">去刷题 →</a></div></div>';
    }

    var list = ids.map(function (id) {
      var q = BY_ID[id];
      return '<a class="litem" href="' + practiceUrl(q.sec, q.id, 'all') + '">' +
        '<div class="litem-head">' +
          '<span class="litem-no">第 ' + q.no + ' 题</span>' +
          '<span class="badge k-' + q.k + '">' + (KINDLABEL[q.k] || q.k) + '</span>' +
          '<span>' + esc(secName(q.sec)) + '</span>' +
          '<span>ID ' + q.id + '</span>' +
        '</div>' +
        '<div class="litem-stem">' + esc(trunc(q.s, 96)) + '</div>' +
      '</a>';
    }).join('');

    return '<div class="page">' + head + '<div class="list">' + list + '</div></div>';
  }

  function answerBrief(q) {
    if (q.k === 'single' || q.k === 'multi' || q.k === 'judge') {
      if (!q.a) return '（无）';
      if (q.k === 'judge') return q.o[q.a[0]].t;
      return q.a.map(function (i) { return LETTERS[i]; }).join('、');
    }
    if (q.k === 'fill') return String(q.a);
    if (q.k === 'match') return '见题目';
    return '—';
  }

  function myBrief(q, rec) {
    if (!rec) return '';
    if (q.k === 'single' || q.k === 'multi') return rec.a.map(function (i) { return LETTERS[i]; }).join('、');
    if (q.k === 'judge') return q.o[rec.a[0]] ? q.o[rec.a[0]].t : '—';
    if (q.k === 'fill') return String(rec.a);
    if (q.k === 'match') return '已作答';
    return '—';
  }

  // ---------------------------------------------------------------- 搜索
  function searchHTML(r) {
    var q = r.q || '';
    return '<div class="page narrow">' +
      '<div class="pagehead"><div><h1>搜索题目</h1><p>可按题干文字、选项文字、题号或题目 ID 搜索</p></div></div>' +
      '<div class="searchbar">' +
        '<span class="sico">🔍</span>' +
        '<input id="search-input" type="search" placeholder="例如：左视图 / 图纸面积 / 1753760" value="' + esc(q) + '" autocomplete="off">' +
      '</div>' +
      '<div id="search-results">' + searchResultsHTML(q) + '</div>' +
    '</div>';
  }

  function hl(text, term) {
    var e = esc(text);
    if (!term) return e;
    var tt = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return e.replace(new RegExp(tt, 'ig'), function (m) { return '<mark>' + m + '</mark>'; }); }
    catch (err) { return e; }
  }

  function searchResultsHTML(q) {
    var t = String(q || '').trim();
    if (!t) return '<div class="search-count">输入关键词开始搜索（支持题干、选项、题号、ID）</div>';
    var tl = t.toLowerCase();
    var hits = [];
    for (var i = 0; i < QS.length; i++) {
      var qq = QS[i];
      var hit = false;
      if (String(qq.id).indexOf(tl) >= 0) hit = true;
      else if (String(qq.no) === tl) hit = true;
      else if (qq.s && qq.s.toLowerCase().indexOf(tl) >= 0) hit = true;
      else if (qq.o) {
        for (var j = 0; j < qq.o.length; j++) {
          if (qq.o[j].t && qq.o[j].t.toLowerCase().indexOf(tl) >= 0) { hit = true; break; }
        }
      }
      if (hit) hits.push(qq);
    }
    if (!hits.length) {
      return '<div class="empty-state"><h2>没有找到相关题目</h2><p>换个关键词试试，比如「左视图」「齿轮」「1753760」。</p></div>';
    }
    var show = hits.slice(0, 100);
    var h = '<div class="search-count">共找到 ' + hits.length + ' 条结果' + (hits.length > show.length ? '（显示前 ' + show.length + ' 条）' : '') + '</div>';
    h += '<div class="list">' + show.map(function (qq) {
      return '<a class="litem" href="' + practiceUrl(qq.sec, qq.id, 'all') + '">' +
        '<div class="litem-head">' +
          '<span class="litem-no">第 ' + qq.no + ' 题</span>' +
          '<span class="badge k-' + qq.k + '">' + (KINDLABEL[qq.k] || qq.k) + '</span>' +
          '<span>' + esc(secName(qq.sec)) + '</span>' +
          '<span>ID ' + qq.id + '</span>' +
        '</div>' +
        '<div class="litem-stem">' + hl(trunc(qq.s, 120), t) + '</div>' +
      '</a>';
    }).join('') + '</div>';
    return h;
  }

  // ---------------------------------------------------------------- 事件
  document.addEventListener('click', function (e) {
    var tgt = e.target;
    if (tgt && tgt.classList && tgt.classList.contains('modal-back')) { closeOverlay(); return; }
    if (tgt && tgt.closest) {
      if (tgt.closest('.lightbox')) { closeOverlay(); return; }
      var z = tgt.closest('[data-zoom]');
      if (z) { openLightbox(z.getAttribute('data-zoom')); return; }
    }

    var el = tgt && tgt.closest ? tgt.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');

    if (act === 'opt') { onOpt(Number(el.getAttribute('data-idx'))); return; }
    if (act === 'submit-multi') { submitMulti(); return; }
    if (act === 'submit-fill') { submitFill(); return; }
    if (act === 'submit-match') { submitMatch(); return; }
    if (act === 'prev') { goSibling(-1); return; }
    if (act === 'next') { goSibling(1); return; }
    if (act === 'redo') { redoQuestion(); return; }
    if (act === 'peek') { togglePeek(); return; }
    if (act === 'toggle-fav') { toggleFav(); return; }
    if (act === 'auto-next') {
      S.set.autoNext = !S.set.autoNext;
      save();
      render(false);
      toast(S.set.autoNext ? '自动下一题：已开启（答对后跳下一题）' : '自动下一题：已关闭');
      return;
    }
    if (act === 'palette') { openPalette(); return; }
    if (act === 'settings') { openSettings(); return; }
    if (act === 'close-overlay') { closeOverlay(); return; }
    if (act === 'jump') { jumpTo(Number(el.getAttribute('data-qid'))); return; }
    if (act === 'random-quiz') { startRandomQuiz(20); return; }

    if (act === 'clear-wrong') {
      if (!confirm('确定清空错题本吗？这会删除所有答错的记录。')) return;
      for (var id in S.ans) if (S.ans[id] && !S.ans[id].ok) delete S.ans[id];
      save(); render(false); return;
    }
    if (act === 'clear-fav') {
      if (!confirm('确定清空收藏夹吗？')) return;
      S.fav = []; save(); render(false); return;
    }
    if (act === 'reset-sec') {
      if (!cur) return;
      if (cur.sec === 'random') { toast('随机练习无法单独重置'); return; }
      if (!confirm('确定清空「' + secName(cur.sec) + '」的全部答题记录吗？')) return;
      (SECQ[cur.sec] || []).forEach(function (id) { delete S.ans[id]; });
      save(); closeOverlay(); render(false); return;
    }
    if (act === 'reset-all') {
      if (!confirm('确定清空全部学习进度吗？此操作不可恢复。')) return;
      S.ans = {}; S.fav = []; S.last = null;
      save(); closeOverlay(); render(false); return;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'search-input') {
      var box = document.getElementById('search-results');
      if (box) box.innerHTML = searchResultsHTML(t.value);
      try { history.replaceState(null, '', '#/search?q=' + encodeURIComponent(t.value)); } catch (err) {}
    } else if (t.id === 'fill-input') {
      scratch.text = t.value;
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.match !== undefined) {
      if (scratch.match) scratch.match[Number(t.dataset.match)] = t.value;
    } else if (t.dataset.setting === 'autoNext') {
      S.set.autoNext = !!t.checked;
      save();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { if (overlay.innerHTML) { closeOverlay(); e.preventDefault(); } return; }

    var tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    var r = route();
    if (r.view !== 'practice' || !cur) return;

    if (e.key === 'ArrowLeft') { e.preventDefault(); goSibling(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); goSibling(1); return; }

    var q = BY_ID[cur.qid];
    var answered = !!S.ans[cur.qid];

    if (e.key === 'Enter') {
      if (q && q.k === 'multi' && !answered) { e.preventDefault(); submitMulti(); return; }
      if (answered) { e.preventDefault(); goSibling(1); return; }
      return;
    }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFav(); return; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); togglePeek(); return; }
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); openPalette(); return; }

    var idx = -1;
    if (/^[1-6]$/.test(e.key)) idx = Number(e.key) - 1;
    else if (/^[a-fA-F]$/.test(e.key)) idx = e.key.toLowerCase().charCodeAt(0) - 97;
    if (idx >= 0 && q && (q.k === 'single' || q.k === 'multi' || q.k === 'judge')) {
      if (idx < (q.o || []).length) { e.preventDefault(); onOpt(idx); }
    }
  });

  document.getElementById('theme-toggle').addEventListener('click', function () {
    S.theme = (S.theme === 'dark') ? 'light' : 'dark';
    applyTheme(); save();
  });

  window.addEventListener('hashchange', function () { render(true); });

  // ---------------------------------------------------------------- 启动
  applyTheme();
  render(true);

})();
