/* ============================================================
 * 培训自学系统 一期 · 学习壳（2026-12-02）
 * 嵌在 index.html 培训专题页里，只启用 training-basic。
 * 设计：不动云端正文 HTML，在 renderTrainingTopicPage 末尾调 injectLearningShell，
 *       给每个 tp-pane 底部追加「本节签收 / 抽题 / 实战对练」工具条。
 *       每次 Realtime 重渲染 body.innerHTML 后会自动重新注入。
 * 表：learning_records（留痕）、training_drills（题库）
 * ============================================================ */
(function () {
  'use strict';
  var PAGE_KEY = 'training-basic';
  var SECTION_NAME = { '0': '品牌资质与信任背书', '1': '核心参数', '2': '佩戴与护理常识' };

  var drills = [];          // 本页题库
  var myRecords = [];       // 我的留痕
  var recordsLoaded = false;
  var LS = null;            // supabase 客户端引用（用全局）

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function db() { return (typeof supabase !== 'undefined' && supabase) ? supabase : null; }
  function me() {
    var u = (typeof currentUser !== 'undefined') ? currentUser : null;
    var p = (typeof currentProfile !== 'undefined') ? currentProfile : null;
    return { id: u ? u.id : null, name: (p && p.name) || (p && p.real_name) || '未知' };
  }
  function toast(msg, type) {
    if (typeof window.showToast === 'function') return window.showToast(msg, type);
    console.log('[学习]', msg);
  }

  /* ---------- 数据加载 ---------- */
  function loadDrills() {
    var s = db(); if (!s) return Promise.resolve([]);
    return s.from('training_drills').select('*').eq('page_key', PAGE_KEY).eq('active', true).order('sort_order')
      .then(function (r) { drills = r.data || []; return drills; })
      .catch(function (e) { console.error('题库加载失败', e); return []; });
  }
  function loadMyRecords() {
    var s = db(); if (!s) { recordsLoaded = true; return Promise.resolve([]); }
    var m = me();
    if (!m.id) { recordsLoaded = true; return Promise.resolve([]); }
    return s.from('learning_records').select('*').eq('user_id', m.id).eq('page_key', PAGE_KEY)
      .then(function (r) { myRecords = r.data || []; recordsLoaded = true; return myRecords; })
      .catch(function (e) { console.error('学习记录加载失败', e); recordsLoaded = true; return []; });
  }
  function writeRecord(action, section, payload, passed, score) {
    var s = db(); if (!s) return Promise.resolve(false);
    var m = me();
    if (!m.id) { toast('请先登录再学习', 'error'); return Promise.resolve(false); }
    var row = { user_id: m.id, user_name: m.name, page_key: PAGE_KEY, section_key: String(section),
      action: action, payload: payload || null, passed: !!passed, score: (score == null ? null : score) };
    return s.from('learning_records').insert([row]).then(function (r) {
      if (r.error) { toast('记录保存失败：' + r.error.message, 'error'); return false; }
      myRecords.push(Object.assign({ id: null, created_at: new Date().toISOString() }, row));
      return true;
    }).catch(function (e) { toast('记录保存失败', 'error'); console.error(e); return false; });
  }

  /* ---------- 状态查询 ---------- */
  function recsOf(section, action) {
    return myRecords.filter(function (r) { return String(r.section_key) === String(section) && r.action === action; });
  }
  function sectionState(section) {
    var signed = recsOf(section, 'sign');
    var quizzes = recsOf(section, 'quiz');
    var chats = recsOf(section, 'chat');
    var quizPass = quizzes.some(function (r) { return r.passed; });
    var chatDone = chats.length > 0;
    if (signed.length && quizPass && chatDone) return { cls: 'ok', label: '✅ 已完成' };
    if (signed.length) return { cls: 'doing', label: '🟡 已签收·待过关' };
    return { cls: 'todo', label: '⬜ 未开始' };
  }

  /* ---------- 样式（只注入一次） ---------- */
  function ensureStyle() {
    if (document.getElementById('ls-style')) return;
    var st = document.createElement('style');
    st.id = 'ls-style';
    st.textContent = [
      '.ls-bar{margin:18px 0 6px;padding:14px 16px;border:1px solid #d1fae5;border-radius:10px;background:#f0fdf4;font-family:inherit}',
      '.ls-bar-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.ls-bar-title{font-weight:700;font-size:14px;color:#065f46}',
      '.ls-bar-state{font-size:12px;padding:3px 10px;border-radius:20px;background:#fff;border:1px solid #a7f3d0;color:#047857}',
      '.ls-bar-state.ok{background:#10b981;color:#fff;border-color:#10b981}',
      '.ls-bar-state.doing{background:#fef3c7;color:#92400e;border-color:#fcd34d}',
      '.ls-bar-state.todo{background:#f3f4f6;color:#6b7280;border-color:#e5e7eb}',
      '.ls-bar-sub{font-size:12px;color:#6b7280;margin-top:8px}',
      '.ls-btn{padding:7px 14px;margin:8px 8px 0 0;border:1px solid #10b981;background:#fff;color:#059669;border-radius:8px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:500}',
      '.ls-btn:hover{background:#10b981;color:#fff}',
      '.ls-btn.primary{background:#10b981;color:#fff}',
      '.ls-btn.primary:hover{background:#059669}',
      '.ls-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.ls-mask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:3000;display:flex;align-items:center;justify-content:center;padding:20px}',
      '.ls-modal{background:#fff;border-radius:14px;max-width:560px;width:100%;max-height:86vh;overflow:auto;padding:24px 26px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit}',
      '.ls-modal h3{margin:0 0 6px;font-size:18px;color:#065f46}',
      '.ls-modal .ls-tip{font-size:13px;color:#6b7280;margin-bottom:16px}',
      '.ls-q{margin:14px 0;padding:14px;border:1px solid #e5e7eb;border-radius:10px}',
      '.ls-q-title{font-size:14px;font-weight:600;color:#111827;margin-bottom:10px;line-height:1.6}',
      '.ls-opt{display:block;width:100%;text-align:left;padding:9px 12px;margin:6px 0;border:1px solid #e5e7eb;border-radius:8px;background:#fff;font-size:13px;color:#374151;cursor:pointer;font-family:inherit;line-height:1.5}',
      '.ls-opt:hover{border-color:#10b981;background:#f0fdf4}',
      '.ls-opt.sel{border-color:#10b981;background:#d1fae5;color:#065f46}',
      '.ls-fb{margin-top:12px;padding:12px;border-radius:8px;font-size:13px;line-height:1.7}',
      '.ls-fb.right{background:#d1fae5;color:#065f46}',
      '.ls-fb.wrong{background:#fee2e2;color:#991b1b}',
      '.ls-customer{margin:12px 0;padding:14px;background:#eff6ff;border-left:3px solid #3b82f6;border-radius:8px;font-size:14px;color:#1e3a5f;line-height:1.7}',
      '.ls-textarea{width:100%;min-height:96px;padding:12px;border:1px solid #d1d5db;border-radius:8px;font-size:13px;font-family:inherit;line-height:1.6;resize:vertical;box-sizing:border-box}',
      '.ls-std{margin-top:12px;padding:14px;background:#f0fdf4;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;color:#065f46;line-height:1.8}',
      '.ls-std b{display:block;margin-bottom:6px;color:#047857}',
      '.ls-redline{margin-top:10px;padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;color:#b91c1c;line-height:1.6}',
      '.ls-x{float:right;cursor:pointer;color:#9ca3af;font-size:20px;line-height:1;border:0;background:none}',
      '.ls-x:hover{color:#374151}',
      '.ls-progress{font-size:12px;color:#059669;margin-top:10px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------- 抽题弹窗 ---------- */
  function openQuizModal(section, onPass) {
    var pool = drills.filter(function (d) { return d.type === 'quiz' && String(d.section_key) === String(section); });
    if (!pool.length) { toast('本节抽题还没准备好，先签收吧', 'error'); if (onPass) onPass(false); return; }
    // 随机抽最多 2 道
    var picked = pool.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 2);
    var answers = {};
    var mask = document.createElement('div');
    mask.className = 'ls-mask';
    var html = '<div class="ls-modal"><button class="ls-x" data-x>×</button>'
      + '<h3>🎯 本节过关抽题</h3>'
      + '<div class="ls-tip">《' + esc(SECTION_NAME[section] || section) + '》随机 ' + picked.length + ' 题，全答对才算学完这节。</div>';
    picked.forEach(function (q, qi) {
      html += '<div class="ls-q"><div class="ls-q-title">' + (qi + 1) + '. ' + esc(q.stem) + '</div>';
      var opts = q.options || [];
      opts.forEach(function (o, oi) {
        html += '<button class="ls-opt" data-q="' + qi + '" data-o="' + oi + '">' + String.fromCharCode(65 + oi) + '. ' + esc(o) + '</button>';
      });
      html += '<div class="ls-fb" id="lsfb-' + qi + '" style="display:none"></div></div>';
    });
    html += '<div style="margin-top:18px;text-align:right">'
      + '<button class="ls-btn primary" id="ls-submit" disabled>提交答案</button></div></div>';
    mask.innerHTML = html;
    document.body.appendChild(mask);

    function close() { mask.remove(); }
    mask.querySelector('[data-x]').onclick = close;
    mask.onclick = function (e) { if (e.target === mask) close(); };
    mask.querySelectorAll('.ls-opt').forEach(function (b) {
      b.onclick = function () {
        var qi = b.getAttribute('data-q'), oi = +b.getAttribute('data-o');
        answers[qi] = oi;
        mask.querySelectorAll('.ls-opt[data-q="' + qi + '"]').forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel');
        var all = picked.every(function (_, k) { return answers[k] != null; });
        mask.querySelector('#ls-submit').disabled = !all;
      };
    });
    mask.querySelector('#ls-submit').onclick = function () {
      var right = 0;
      picked.forEach(function (q, qi) {
        var ok = answers[qi] === q.answer;
        if (ok) right++;
        var fb = mask.querySelector('#lsfb-' + qi);
        fb.style.display = 'block';
        fb.className = 'ls-fb ' + (ok ? 'right' : 'wrong');
        fb.innerHTML = (ok ? '✅ 答对了' : '❌ 正确答案：' + String.fromCharCode(65 + q.answer))
          + (q.explain ? '<br>' + esc(q.explain) : '');
      });
      var pass = right === picked.length;
      writeRecord('quiz', section, { picked: picked.map(function (q) { return { id: q.id, stem: q.stem, chosen: answers[picked.indexOf(q)], correct: q.answer }; }), right: right, total: picked.length }, pass, right);
      var sub = mask.querySelector('#ls-submit');
      sub.disabled = true;
      var tip = document.createElement('div');
      tip.className = 'ls-progress';
      tip.innerHTML = pass ? '🎉 全对，过关！' : '答错 ' + (picked.length - right) + ' 题，请记牢讲解后重试。';
      sub.parentNode.insertBefore(tip, sub);
      var again = document.createElement('button');
      again.className = 'ls-btn';
      again.textContent = pass ? '完成' : '重新抽题';
      again.style.marginLeft = '8px';
      again.onclick = function () { if (pass && onPass) onPass(true); close(); if (!pass) openQuizModal(section, onPass); };
      sub.parentNode.appendChild(again);
    };
  }

  /* ---------- 实战对练弹窗 ---------- */
  function openChatModal(section) {
    var pool = drills.filter(function (d) { return d.type === 'chat' && String(d.section_key) === String(section); });
    if (!pool.length) { toast('本节对练还没准备好', 'error'); return; }
    var d = pool[Math.floor(Math.random() * pool.length)];
    var mask = document.createElement('div');
    mask.className = 'ls-mask';
    var html = '<div class="ls-modal"><button class="ls-x" data-x>×</button>'
      + '<h3>💬 实战对练</h3>'
      + '<div class="ls-tip">模拟客户来问，你按平时对客的方式回复，系统按话术要点给分。</div>'
      + '<div style="font-size:12px;color:#9ca3af">场景：' + esc(d.stem) + '</div>'
      + '<div class="ls-customer">🧑 客户：' + esc(d.customer || '') + '</div>'
      + '<textarea class="ls-textarea" id="ls-reply" placeholder="输入你打算发给客户的话…"></textarea>'
      + '<div style="margin-top:14px;text-align:right"><button class="ls-btn primary" id="ls-send">提交回复</button></div>'
      + '<div id="ls-chatfb"></div></div>';
    mask.innerHTML = html;
    document.body.appendChild(mask);
    function close() { mask.remove(); }
    mask.querySelector('[data-x]').onclick = close;
    mask.onclick = function (e) { if (e.target === mask) close(); };
    mask.querySelector('#ls-send').onclick = function () {
      var reply = (mask.querySelector('#ls-reply').value || '').trim();
      if (!reply) { toast('先写回复再提交', 'error'); return; }
      var points = d.points || [];
      var hit = points.filter(function (p) { return reply.indexOf(p) >= 0; });
      var ratio = points.length ? hit.length / points.length : 0;
      var RED = ['定制散光', '散光定制', '定制轴位', '散光我们可以定制', '定制散光镜片'];
      var redHit = RED.filter(function (b) { return reply.indexOf(b) >= 0; });
      var pass = ratio >= 0.6 && redHit.length === 0;
      var fb = mask.querySelector('#ls-chatfb');
      var out = '<div class="ls-fb ' + (pass ? 'right' : 'wrong') + '">'
        + (pass ? '✅ 判定：合格' : '❌ 判定：需改进') + '　要点命中 ' + hit.length + '/' + points.length
        + (hit.length < points.length ? '<br>漏掉的话术要点：' + esc(points.filter(function (p) { return hit.indexOf(p) < 0; }).join('、')) : '')
        + '</div>';
      if (redHit.length) out += '<div class="ls-redline">🚫 踩红线：你的回复里出现了「' + esc(redHit.join('、'))
        + '」。公司没有散光定制业务，绝对不能这样承诺。务必改成：在售均为普通款、建议咨询验光师、不承诺矫正散光效果。</div>';
      out += '<div class="ls-std"><b>📖 标准话术（对照学习）</b>' + esc(d.standard || '') + '</div>'
        + (d.explain ? '<div class="ls-bar-sub" style="margin-top:10px">💡 ' + esc(d.explain) + '</div>' : '');
      fb.innerHTML = out;
      writeRecord('chat', section, { drill_id: d.id, stem: d.stem, customer: d.customer, reply: reply, hit: hit, miss: points.filter(function (p) { return hit.indexOf(p) < 0; }), redline: redHit }, pass, Math.round(ratio * 100));
      mask.querySelector('#ls-send').disabled = true;
      var again = document.createElement('button');
      again.className = 'ls-btn';
      again.textContent = '再练一题';
      again.style.marginTop = '12px';
      again.onclick = function () { close(); openChatModal(section); };
      fb.appendChild(again);
    };
  }

  /* ---------- 注入工具条 ---------- */
  function injectLearningShell(key, body) {
    if (key !== PAGE_KEY || !body) return;
    ensureStyle();
    var m = me();
    if (!m.id) return; // 未登录不显示（跟工作台一致）

    // 数据还没回来：异步加载完再注入一次
    if (!recordsLoaded) {
      Promise.all([loadDrills(), loadMyRecords()]).then(function () {
        injectLearningShell(key, body);
      });
      return;
    }

    var panes = body.querySelectorAll('.tp-pane[data-tp-pane]');
    panes.forEach(function (pane) {
      // 幂等：已注入过就跳过（避免重复 append）
      if (pane.querySelector('.ls-bar')) return;
      var section = pane.getAttribute('data-tp-pane');
      var st = sectionState(section);
      var bar = document.createElement('div');
      bar.className = 'ls-bar';
      var signed = recsOf(section, 'sign').length > 0;
      var quizPass = recsOf(section, 'quiz').some(function (r) { return r.passed; });
      bar.innerHTML = '<div class="ls-bar-head">'
        + '<span class="ls-bar-title">📘 本节自学</span>'
        + '<span class="ls-bar-state ' + st.cls + '">' + st.label + '</span>'
        + '</div>'
        + '<div class="ls-bar-sub">'
        + '签收：' + (signed ? '✅' : '未完成') + '　|　过关抽题：' + (quizPass ? '✅' : '未过') + '　|　实战对练：' + (recsOf(section, 'chat').length ? '✅' : '未练')
        + '</div>'
        + '<div class="ls-btns"></div>';
      var btns = bar.querySelector('.ls-btns');

      var bSign = document.createElement('button');
      bSign.className = 'ls-btn primary';
      bSign.textContent = signed ? '✓ 已签收' : '✅ 我已学完，签收';
      bSign.disabled = signed;
      bSign.onclick = function () {
        writeRecord('sign', section, { name: SECTION_NAME[section] || section }, true, null).then(function (ok) {
          if (!ok) return;
          toast('已签收，来做几道题确认学会了', 'success');
          openQuizModal(section, function () {});
        });
      };
      btns.appendChild(bSign);

      var bQuiz = document.createElement('button');
      bQuiz.className = 'ls-btn';
      bQuiz.textContent = '🎯 ' + (quizPass ? '再抽一次' : '过关抽题');
      bQuiz.onclick = function () { openQuizModal(section, function () {}); };
      btns.appendChild(bQuiz);

      var bChat = document.createElement('button');
      bChat.className = 'ls-btn';
      bChat.textContent = '💬 实战对练';
      bChat.onclick = function () { openChatModal(section); };
      btns.appendChild(bChat);

      pane.appendChild(bar);
    });
  }

  window.injectLearningShell = injectLearningShell;
})();
