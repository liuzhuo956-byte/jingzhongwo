// app.js —— 自我·他人 响应式网站主逻辑（自评 / 邀请 / 好友填写 / 结果）
(function () {
  'use strict';
  const DATA = window.DATA;
  const A = window.ANALYZE;
  const LS_SELF = 'sv_self', LS_PEERS = 'sv_peers', LS_SURVEY = 'sv_survey_id', LS_RID = 'sv_rid';
  const LS_MY_EVALS = 'sv_my_evals', LS_MY_NAME = 'sv_my_name';

  // ---------- 状态 ----------
  let self = load(LS_SELF, { ratings: Array(18).fill(null), tags: [], metaphors: {}, reasons: {} });
  let peers = load(LS_PEERS, []);
  let selfIdx = 0, peerIdx = 0;
  let peer = null; // 临时好友作答
  let current = 'launch';
  let hist = []; // 浏览历史栈，供返回按钮使用

  // 当前测评短码：URL ?s= → hash 内 ?s= → 本地存储
  function currentSurveyId() {
    const fromSearch = new URLSearchParams(location.search).get('s');
    if (fromSearch) return fromSearch;
    const m = (location.hash || '').match(/[?&]s=([a-z0-9]{4,16})/);
    if (m) return m[1];
    return localStorage.getItem(LS_SURVEY) || null;
  }

  function load(k, def) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // 设备端随机会话标识：匿名、非 PII，仅用于同设备去重与归因
  function getRespondentId() {
    let id = load(LS_RID, null);
    if (!id) {
      id = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID()
        : 'r' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      save(LS_RID, id);
    }
    return id;
  }

  // ---------- 评价者本地档案：我的评价（匿名，仅本机） ----------
  function getMyEvals() { return load(LS_MY_EVALS, []); }
  function saveMyEvals(a) { save(LS_MY_EVALS, a); }
  function getMyEval(sid) { return getMyEvals().find(e => e.sid === sid) || null; }
  function upsertMyEval(sid, patch) {
    const arr = getMyEvals();
    let rec = arr.find(e => e.sid === sid);
    if (!rec) { rec = { sid: sid, openedAt: Date.now() }; arr.push(rec); }
    Object.assign(rec, patch);
    saveMyEvals(arr);
    return rec;
  }
  function touchMyEval(sid) { return upsertMyEval(sid, {}); }
  function getMyName() { return load(LS_MY_NAME, ''); }
  function setMyName(v) { save(LS_MY_NAME, (v || '').trim()); }
  function maskRid(id) { return id && id.length > 12 ? id.slice(0, 8) + '…' + id.slice(-4) : (id || ''); }
  function fmtDate(d) { d = new Date(d); if (isNaN(d)) return '—'; const p = n => ('' + n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function avgRating(arr) { if (!arr || !arr.length) return null; const v = arr.filter(x => x != null); if (!v.length) return null; return v.reduce((a, b) => a + b, 0) / v.length; }
  function prefillPeer(d) {
    return {
      circle: d.circle || '其他',
      ratings: (d.ratings || Array(18).fill(null)).slice(),
      tags: (d.tags || []).slice(),
      metaphors: Object.assign({}, d.metaphors || {}),
      reasons: Object.assign({}, d.reasons || {}),
      seconds: 0, start: Date.now(),
      respondent_id: getRespondentId()
    };
  }

  // ---------- 登录态路由保护 ----------
  // 需要登录的动作：未登录则弹出登录/注册，登录成功后自动继续。
  // 离线 / 未配置后端（STORE.enabled=false）→ 走本地匿名模式，无需登录。
  function requireAuth(action) {
    if (!window.STORE || !STORE.enabled || !window.AUTH) { action(); return; }
    if (AUTH.isAuthed()) { action(); return; }
    AUTH.open(action);
  }

  // ---------- 路由 ----------
  const VIEWS = ['launch','self-guide','self-quiz','self-tags','self-metaphor','self-done',
    'invite','peer-enter','peer-land','peer-quiz','peer-tags','peer-metaphor','peer-done','mine-evals',
    'result-overview','result-dims','result-johari','result-circles','result-tags','result-metaphor','result-wall'];

  // ---------- 滚动进场动画 ----------
  const revealObserver = (typeof IntersectionObserver === 'function') ? new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); revealObserver.unobserve(e.target); } });
  }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' }) : null;
  function applyReveal(scope) {
    const sel = '.card,.subhead,.res-nav a,.jw-cell,.met-cmp,.cr-row,.wall .wc,.db-row,.ann,.guide-list li,.res-head,.diff-badge,.hero > *';
    (scope || document).querySelectorAll(sel).forEach((el, i) => {
      if (el.dataset.revealed) return;
      el.dataset.revealed = '1';
      el.classList.add('reveal');
      if (revealObserver) { el.style.transitionDelay = (Math.min(i, 6) * 55) + 'ms'; revealObserver.observe(el); }
      else el.classList.add('in');
    });
  }

  function go(view, opts) {
    opts = opts || {};
    if (!VIEWS.includes(view)) view = 'launch';
    if (!opts.noPush && view !== current) hist.push(current);
    current = view;
    VIEWS.forEach(v => {
      const el = document.getElementById('view-' + v);
      if (el) el.classList.toggle('active', v === view);
    });
    const isLaunch = view === 'launch';
    const isResult = view.indexOf('result-') === 0;
    document.getElementById('topback').style.display = isLaunch ? 'none' : 'inline-block';
    // 底部切换栏：非首页显示；结果页显示 7 个切换，其余页显示"查看结果"入口
    const tabbar = document.getElementById('tabbar');
    tabbar.classList.toggle('show', !isLaunch && view !== 'mine-evals');
    tabbar.classList.toggle('result-mode', isResult);
    if (isResult) tabbar.querySelectorAll('.tab-pages button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    window.scrollTo(0, 0);
    if (view === 'self-quiz') renderSelfQuiz();
    if (view === 'self-tags') renderSelfTags();
    if (view === 'self-metaphor') renderSelfMetaphor();
    if (view === 'self-done') renderSelfDone();
    if (view === 'invite') renderInvite();
    if (view === 'mine-evals') renderMine();
    if (view === 'peer-enter') renderPeerEnter();
    if (view === 'peer-land') renderPeerLand();
    if (view === 'peer-quiz') renderPeerQuiz();
    if (view === 'peer-tags') renderPeerTags();
    if (view === 'peer-metaphor') renderPeerMetaphor();
    if (view === 'result-overview') renderOverview();
    if (view === 'result-dims') renderDims();
    if (view === 'result-johari') renderJohari();
    if (view === 'result-circles') renderCircles();
    if (view === 'result-tags') renderTags();
    if (view === 'result-metaphor') renderMetaphor();
    if (view === 'result-wall') renderWall();
    applyReveal(document.getElementById('view-' + view));
  }

  function back() {
    if (hist.length) go(hist.pop(), { noPush: true });
    else go('launch');
  }

  // ---------- 自评：引导 ----------
  function startSelf() { requireAuth(function () { selfIdx = 0; save(LS_SELF, self); go('self-quiz'); }); }

  // ---------- 测评步进器（自评/他评共用） ----------
  function renderQuizCard(type) {
    const isSelf = type === 'self';
    const questions = isSelf ? DATA.SELF_Q : DATA.PEER_Q;
    const ratings = isSelf ? self.ratings : peer.ratings;
    const idx = isSelf ? selfIdx : peerIdx;
    const total = questions.length;
    const q = questions[idx];
    const picked = ratings[idx];
    const body = document.getElementById((isSelf ? 'selfq' : 'peerq') + '-body');
    body.innerHTML =
      `<div class="q-index">第 ${idx + 1} / ${total} 题</div>` +
      `<div class="q-text">${q.q}</div>` +
      (q.scene ? '<span class="q-scene">· 情境</span>' : '') +
      `<div class="scale">` + DATA.SCALE.map(s =>
        `<button class="${picked === s.n ? 'sel' : ''}" onclick="SV.pickQuiz('${type}',${idx},${s.n})"><span class="pip"></span>${s.t}</button>`
      ).join('') + `</div>`;
    const pct = ((idx + 1) / total) * 100;
    document.getElementById((isSelf ? 'selfq' : 'peerq') + '-prog').style.width = pct + '%';
    document.getElementById((isSelf ? 'selfq' : 'peerq') + '-label').textContent =
      isSelf ? `自评进度 · 已答 ${self.ratings.filter(v => v != null).length}/${total}` : `好友评价进度 · 已答 ${peer.ratings.filter(v => v != null).length}/${total}`;
    const prevBtn = document.getElementById((isSelf ? 'selfq' : 'peerq') + '-prev');
    const nextBtn = document.getElementById((isSelf ? 'selfq' : 'peerq') + '-next');
    prevBtn.disabled = idx === 0;
    prevBtn.style.opacity = idx === 0 ? .4 : 1;
    nextBtn.disabled = picked == null;
    nextBtn.textContent = idx === total - 1 ? (isSelf ? '下一步：标签' : '下一步：标签') : '下一题';
  }

  function pickQuiz(type, idx, n) {
    if (type === 'self') { self.ratings[idx] = n; save(LS_SELF, self); selfIdx = idx; }
    else { peer.ratings[idx] = n; }
    renderQuizCard(type);
  }
  function quizPrev(type) {
    if (type === 'self') { if (selfIdx > 0) selfIdx--; renderQuizCard('self'); }
    else { if (peerIdx > 0) peerIdx--; renderQuizCard('peer'); }
  }
  function quizNext(type) {
    const total = (type === 'self' ? DATA.SELF_Q : DATA.PEER_Q).length;
    const idx = type === 'self' ? selfIdx : peerIdx;
    const ratings = type === 'self' ? self.ratings : peer.ratings;
    if (ratings[idx] == null) return;
    if (idx < total - 1) { if (type === 'self') selfIdx++; else peerIdx++; renderQuizCard(type); }
    else { go(type === 'self' ? 'self-tags' : 'peer-tags'); }
  }
  function renderSelfQuiz() { selfIdx = Math.max(0, selfIdx); renderStepper('self', 'quiz'); renderQuizCard('self'); }
  function renderPeerQuiz() { peerIdx = Math.max(0, peerIdx); renderStepper('peer', 'quiz'); renderQuizCard('peer'); }

  // ---------- 自评标签 ----------
  function renderSelfTags() {
    renderStepper('self', 'tags');
    const body = document.getElementById('selftags-body');
    body.innerHTML = DATA.SELF_TAGS.map(t =>
      `<span class="chip ${self.tags.includes(t) ? 'on' : ''}" onclick="SV.toggleTag('${t}')">${t}</span>`
    ).join('');
  }
  function toggleTag(t) {
    const i = self.tags.indexOf(t);
    if (i >= 0) self.tags.splice(i, 1); else self.tags.push(t);
    save(LS_SELF, self); renderSelfTags();
  }
  function saveSelfTags() { go('self-metaphor'); }

  // ---------- 三大阶段导航（题目 / 标签 / 隐喻 stepper） ----------
  // type: 'self' | 'peer'；active: 'quiz' | 'tags' | 'metaphor'
  function renderStepper(type, active) {
    const prefix = type === 'self' ? 'self' : 'peer';
    const steps = [
      { key: 'quiz',     label: '题目', view: prefix + '-quiz' },
      { key: 'tags',     label: '标签', view: prefix + '-tags' },
      { key: 'metaphor', label: '隐喻', view: prefix + '-metaphor' }
    ];
    const el = document.getElementById(prefix + '-steps');
    if (!el) return;
    el.innerHTML = steps.map((s, i) =>
      `<button class="${s.key === active ? 'cur' : ''}" onclick="SV.go('${s.view}')">
         <span class="step-ico">${i + 1}</span>${s.label}
       </button>`
    ).join('');
  }

  // ---------- 隐喻（自评/他评共用渲染） ----------
  function renderMetaphorBlock(containerId, m, reasons, isSelf) {
    const body = document.getElementById(containerId);
    body.innerHTML = DATA.METAPHORS.map(b => {
      const picked = m[b.key] || '';
      return `<div class="met-block">
        <div class="met-head"><h3>${b.title}</h3><span class="sub">凭直觉选一个</span></div>
        <div class="met-grid">` + b.list.map(x =>
          `<div class="met-opt ${picked === x[0] ? 'on' : ''}" onclick="SV.pickMet('${isSelf ? 'self' : 'peer'}','${b.key}','${x[0].replace(/'/g, "\\'")}')">
            <div class="name">${x[0]}</div><div class="why">${x[1]}</div></div>`
        ).join('') + `</div>
        <textarea class="reason" placeholder="为什么选它？（可选）" onchange="SV.setReason('${isSelf ? 'self' : 'peer'}','${b.key}',this.value)">${reasons[b.key] || ''}</textarea>
      </div>`;
    }).join('');
  }
  function renderSelfMetaphor() { renderStepper('self', 'metaphor'); renderMetaphorBlock('selfmet-body', self.metaphors, self.reasons, true); }
  function renderPeerMetaphor() { renderStepper('peer', 'metaphor'); renderMetaphorBlock('peermet-body', peer.metaphors, peer.reasons, false); }
  function pickMet(who, key, name) {
    const m = who === 'self' ? self.metaphors : peer.metaphors;
    m[key] = name; if (who === 'self') save(LS_SELF, self);
    renderMetaphorBlock(who === 'self' ? 'selfmet-body' : 'peermet-body', m, who === 'self' ? self.reasons : peer.reasons, who === 'self');
  }
  function setReason(who, key, val) {
    const r = who === 'self' ? self.reasons : peer.reasons;
    r[key] = val; if (who === 'self') save(LS_SELF, self);
  }
  function saveSelfMetaphor() { go('self-done'); }

  // ---------- 好友标签（镜像自评标签） ----------
  function renderPeerTags() {
    renderStepper('peer', 'tags');
    const body = document.getElementById('peertags-body');
    if (!body) return;
    body.innerHTML = DATA.SELF_TAGS.map(t =>
      `<span class="chip ${peer.tags.includes(t) ? 'on' : ''}" onclick="SV.togglePeerTag('${t}')">${t}</span>`
    ).join('');
  }
  function togglePeerTag(t) {
    const i = peer.tags.indexOf(t);
    if (i >= 0) peer.tags.splice(i, 1); else peer.tags.push(t);
    renderPeerTags();
  }
  function savePeerTags() { go('peer-metaphor'); }

  // ---------- 自评完成 ----------
  function renderSelfDone() {
    const metCount = Object.keys(self.metaphors).filter(k => self.metaphors[k]).length;
    document.getElementById('selfdone-sum').innerHTML = [
      ['测评题', self.ratings.filter(v => v != null).length + ' / 18'],
      ['自选标签', self.tags.length + ' 个'],
      ['隐喻投射', metCount + ' / 5 类'],
      ['好友评价', peers.length + ' 份']
    ].map(x => `<li><span>${x[0]}</span><span>${x[1]}</span></li>`).join('');
  }

  // ---------- 邀请 ----------
  function renderInvite() {
    const urlEl = document.getElementById('invite-url');
    const okEl = document.getElementById('invite-copyok');
    const warnEl = document.getElementById('invite-cloudwarn');
    if (warnEl) warnEl.style.display = 'none';
    okEl.style.display = 'none';
    const fallbackUrl = location.origin + location.pathname + '#peer';
    urlEl.textContent = '（生成中…）';
    if (window.STORE && STORE.enabled) {
      // 把主人自评同步到云端，并生成分享链接（含短码 ?s=xxx）
      (async () => {
        try {
          let id = currentSurveyId();
          if (!id) {
            id = await STORE.createSurvey();
            localStorage.setItem(LS_SURVEY, id);
          }
          await STORE.saveSelf(id, self);
          const url = fallbackUrl + '?s=' + id;
          urlEl.textContent = url;
          try { history.replaceState(null, '', '?s=' + id); } catch (e) {}
        } catch (e) {
          console.warn('云端同步失败，回退到本地链接：', e);
          // 云端写入失败（多半是 CloudBase 未配置好：环境ID/匿名登录/安全域名）→ 给出明确提示，而不是静默降级
          urlEl.textContent = fallbackUrl;
          if (warnEl) {
            warnEl.textContent = '⚠️ 云端写入失败：多半是腾讯云 CloudBase 没配置好（环境ID、匿名登录、或安全域名白名单未设置）。已回退为「本机演示链接」（不跨设备）。按《腾讯云 CloudBase 配置指南》核对后刷新本页再生成即可。';
            warnEl.style.display = 'block';
          }
        }
      })();
    } else {
      urlEl.textContent = fallbackUrl;
    }
  }
  function copyInvite() {
    const urlEl = document.getElementById('invite-url');
    const url = urlEl.textContent;
    if (!url || url.indexOf('生成中') >= 0) return;
    const ok = document.getElementById('invite-copyok');
    const done = () => { ok.style.display = 'block'; setTimeout(() => ok.style.display = 'none', 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, done);
    else { const r = document.createRange(); r.selectNode(urlEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { document.execCommand('copy'); } catch (e) {} s.removeAllRanges(); done(); }
  }
  // 演示数据注入功能已移除：产品进入真实匿名收集模式，不再提供一键填充样例。
  function showLoading() {
    let el = document.getElementById('sv-loading');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sv-loading';
      el.className = 'loading-overlay';
      el.innerHTML = '<div class="loading-wrap"><div class="spinner"></div><div>正在生成你的认知画像…</div></div>';
      document.body.appendChild(el);
    }
    requestAnimationFrame(() => el.classList.add('show'));
  }
  function hideLoading() {
    const el = document.getElementById('sv-loading');
    if (el) el.classList.remove('show');
  }

  // ---------- 好友落地 ----------
  function renderPeerLand() {
    const sid = currentSurveyId();
    const body = document.getElementById('peercircle-body');
    const goBtn = document.getElementById('peerland-go');
    const rec = sid ? getMyEval(sid) : null;
    // 已评价过：允许重新评价（更新看法），不再硬阻断
    if (rec && rec.data) {
      const d = new Date(rec.submittedAt || rec.updatedAt || Date.now());
      body.innerHTML = '<p class="peer-done-msg">你已于 ' + fmtDate(d) + ' 评价过 TA（' + (rec.circle || '圈层未记录') + '）。可重新提交以更新你的看法 🌿</p>';
      if (goBtn) { goBtn.disabled = false; goBtn.textContent = '重新评价'; }
      return;
    }
    if (sid) touchMyEval(sid); // 记录"收到邀请"（待评价）
    body.innerHTML = DATA.CIRCLES.map(c =>
      `<span class="chip" data-c="${c}" onclick="SV.pickPeerCircle('${c.replace(/'/g, "\\'")}')">${c}</span>`
    ).join('');
    if (goBtn) { goBtn.disabled = true; goBtn.textContent = '开始评价'; }
  }
  function pickPeerCircle(c) {
    peer = { circle: c, ratings: Array(18).fill(null), tags: [], metaphors: {}, reasons: {}, seconds: 0, start: Date.now() };
    document.querySelectorAll('#peercircle-body .chip').forEach(el => el.classList.toggle('on', el.dataset.c === c));
    document.getElementById('peerland-go').disabled = false;
  }
  function peerStart() {
    const sid = currentSurveyId();
    const rec = sid ? getMyEval(sid) : null;
    if (!peer) {
      if (rec && rec.data) peer = prefillPeer(rec.data); // 重新评价：从历史预填
      else return; // 还没选圈层
    }
    peerIdx = 0; go('peer-quiz');
  }

  // ---------- 好友隐喻提交 ----------
  async function savePeerMetaphor() {
    const sid = currentSurveyId();
    peer.seconds = Math.round((Date.now() - (peer.start || Date.now())) / 1000);
    const submitted = Object.assign({}, peer);
    submitted.respondent_id = getRespondentId();
    submitted.survey_id = sid; // 仅本地用于同设备去重，不进云端 body
    submitted.created_at = new Date().toISOString(); // 用于匿名代号（朋友N）稳定排序
    // 本地：同设备同测评只保留一条（重新评价不重复计数）
    peers = peers.filter(p => !(sid && p.survey_id === sid && p.respondent_id === submitted.respondent_id));
    peers.push(submitted); save(LS_PEERS, peers); peer = null;
    // 记录到"我的评价"（评价者本地历史，便于回看与重评）
    if (sid) {
      upsertMyEval(sid, {
        ownerLabel: submitted.circle ? ('对「' + submitted.circle + '」的 TA') : '对 TA 的评价',
        circle: submitted.circle,
        submittedAt: Date.now(),
        updatedAt: Date.now(),
        data: submitted
      });
    }
    // 云端提交需要登录（好友账号）；登录成功后自动继续，否则仅保留本地
    const doCloud = async function () {
      if (window.STORE && STORE.enabled && sid) {
        try { await STORE.submitPeer(sid, submitted); }
        catch (e) { console.warn('云端提交失败：', e); }
      }
      go('peer-done');
    };
    if (window.AUTH && window.STORE && STORE.enabled && sid) requireAuth(doCloud);
    else go('peer-done');
  }

  // ---------- 评价者：我的评价页 ----------
  function renderMine() {
    const wrap = document.getElementById('mine-list');
    const ridEl = document.getElementById('mine-rid');
    const nameEl = document.getElementById('mine-name');
    if (ridEl) ridEl.textContent = maskRid(getRespondentId());
    if (nameEl) nameEl.value = getMyName();
    const evals = getMyEvals().slice().sort((a, b) => (b.submittedAt || b.openedAt || 0) - (a.submittedAt || a.openedAt || 0));
    if (!evals.length) {
      wrap.innerHTML = '<div class="empty"><div class="big">还没有评价记录</div><p class="note">当你通过朋友分享的链接匿名提交后，记录会显示在这里。可随时回看，或重新评价。</p></div>';
      return;
    }
    wrap.innerHTML = evals.map(rec => {
      const done = !!rec.data;
      const avg = done ? avgRating(rec.data.ratings) : null;
      const metN = done ? Object.keys(rec.data.metaphors || {}).filter(k => rec.data.metaphors[k]).length : 0;
      const status = done ? '已评价' : '待评价';
      const when = done ? fmtDate(rec.submittedAt || rec.updatedAt) : fmtDate(rec.openedAt);
      const preview = done
        ? '<div class="mine-preview">圈层：' + (rec.circle || '—') + ' · 综合评分 ' + (avg != null ? avg.toFixed(1) : '—') + ' / 5 · 隐喻 ' + metN + '/5</div>'
        : '<div class="mine-preview muted">尚未提交，点击去评价。</div>';
      const act = '<button class="btn btn-primary" onclick="SV.openReeval(\'' + rec.sid + '\')">' + (done ? '重新评价' : '去评价') + '</button>';
      return '<div class="card mine-card">' +
        '<div class="mine-card-head">' +
          '<input class="mine-label" value="' + ((rec.ownerLabel || '对 TA 的评价').replace(/"/g, '&quot;')) + '" placeholder="给这条评价起个备注" onchange="SV.renameEval(\'' + rec.sid + '\', this.value)" />' +
          '<span class="mine-status ' + (done ? 'done' : 'todo') + '">' + status + '</span>' +
        '</div>' +
        '<div class="mine-meta">链接编号 ' + rec.sid + ' · ' + when + '</div>' +
        preview +
        '<div class="mine-actions">' + act + '<button class="btn btn-ghost" onclick="SV.copyEvalLink(\'' + rec.sid + '\')">复制链接</button></div>' +
      '</div>';
    }).join('');
  }
  function openReeval(sid) {
    const rec = getMyEval(sid);
    location.hash = '#peer?s=' + sid;
    if (rec && rec.data) {
      peer = prefillPeer(rec.data);
      peerIdx = 0;
      go('peer-quiz');
    } else {
      peer = null;
      go('peer-land');
    }
  }
  function renameEval(sid, label) { upsertMyEval(sid, { ownerLabel: (label || '').trim() || '对 TA 的评价' }); }
  function copyEvalLink(sid) {
    const url = location.origin + location.pathname + '#peer?s=' + sid;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () {}, function () {});
  }

  // ---------- 评价者：贴链接入口 ----------
  // 从任意文本里提取 s= 短码：支持 #peer?s=xxxx / ?s=xxxx / 链接参数 / 纯 4-16 位字母数字
  function extractSidFromInput(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    let m = s.match(/[?&]s=([a-z0-9]{4,16})/i);
    if (m) return m[1].toLowerCase();
    // 兼容：用户只粘贴了 "a3k9mz2b" 这种短码本身
    m = s.match(/^#?peer\??[?&]?s=([a-z0-9]{4,16})/i);
    if (m) return m[1].toLowerCase();
    if (/^[a-z0-9]{4,16}$/i.test(s)) return s.toLowerCase();
    return null;
  }

  function renderPeerEnter() {
    const input = document.getElementById('peerenter-input');
    const err = document.getElementById('peerenter-err');
    const list = document.getElementById('peerenter-list');
    if (!input || !err || !list) return;
    // 重置状态
    input.value = '';
    err.style.display = 'none';
    err.textContent = '';
    // 列表：按 submittedAt 倒序
    const evals = getMyEvals().slice().sort((a, b) => (b.submittedAt || b.openedAt || 0) - (a.submittedAt || a.openedAt || 0));
    if (!evals.length) {
      list.innerHTML = '<div class="empty"><div class="big">还没有收到过邀请</div><p class="note">请把朋友发给你的链接粘到上面的输入框。已填过的评价会出现在「我的评价」里。</p></div>';
      return;
    }
    list.innerHTML = evals.map(rec => {
      const done = !!rec.data;
      const status = done ? '已评价' : '待评价';
      const when = done ? fmtDate(rec.submittedAt || rec.updatedAt) : fmtDate(rec.openedAt);
      const label = (rec.ownerLabel || '对 TA 的评价').replace(/</g, '&lt;');
      return '<div class="mine-row" onclick="SV.peerEnterFromList(\'' + rec.sid + '\')">' +
        '<div class="mine-row-main">' +
          '<div class="mine-row-title">' + label + '</div>' +
          '<div class="mine-row-meta">链接编号 ' + rec.sid + ' · ' + when + '</div>' +
        '</div>' +
        '<span class="mine-status ' + (done ? 'done' : 'todo') + '">' + status + '</span>' +
      '</div>';
    }).join('');
  }

  function peerEnterOpen() {
    const input = document.getElementById('peerenter-input');
    const err = document.getElementById('peerenter-err');
    if (!input) return;
    const sid = extractSidFromInput(input.value);
    if (!sid) {
      err.textContent = '看起来不像有效的链接，请检查是否完整粘贴（含 ?s=xxxxxxxx 部分）。';
      err.style.display = 'block';
      input.focus();
      return;
    }
    err.style.display = 'none';
    goPeerSurvey(sid);
  }

  function peerEnterFromList(sid) {
    if (!sid) return;
    goPeerSurvey(sid);
  }

  // 统一入口：设置 hash + 本地存短码 + 跳 peer-land
  function goPeerSurvey(sid) {
    try { save(LS_SURVEY, sid); } catch (e) {}
    location.hash = '#peer?s=' + sid;
    // peer-land 渲染时已会自己从 currentSurveyId() 读到 sid
    go('peer-land');
  }

  // ---------- 结果：汇总 ----------
  function buildResult() {
    const valid = self.ratings.filter(v => v != null).length === 18 ? self.ratings : null;
    if (!valid) return null;
    return A.build(self.ratings, peers, self.metaphors);
  }

  // 从云端拉取最新自评 + 好友评价，写回本地（云端为权威）
  async function refreshFromCloud() {
    if (!(window.STORE && STORE.enabled)) return false;
    const sid = currentSurveyId();
    if (!sid) return false;
    try {
      const data = await STORE.loadAll(sid);
      if (data.survey && data.survey.owner_self) {
        self = data.survey.owner_self;
        save(LS_SELF, self);
      }
      if (data.peers && data.peers.length) {
        peers = data.peers;
        save(LS_PEERS, peers);
      }
      return true;
    } catch (e) {
      console.warn('云端拉取失败：', e);
      return false;
    }
  }
  // 手动同步入口（绑定在结果页「从云端同步」按钮）
  async function syncFromCloud() {
    showLoading();
    const ok = await refreshFromCloud();
    hideLoading();
    if (current.indexOf('result-') === 0) go(current, { noPush: true });
    return ok;
  }
  // 结果总览入口卡片的线条图标（Claude 风，三色域，currentColor）
  const NAV_ICONS = {
    'result-dims': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="12,3 19.3,7.5 19.3,16.5 12,21 4.7,16.5 4.7,7.5"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>',
    'result-johari': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>',
    'result-circles': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>',
    'result-tags': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.6L6 20V5a1 1 0 0 1 1-1z"/></svg>',
    'result-metaphor': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/></svg>',
    'result-wall': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>'
  };
  const RN_ARROW = '<svg class="rn-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  function renderOverview() {
    const r = buildResult();
    const lead = document.getElementById('res-lead');
    const diffEl = document.getElementById('res-diff');
    const nav = document.getElementById('res-nav');
    const foot = document.getElementById('res-foot');
    if (!r) {
      lead.textContent = '还没有数据。';
      diffEl.textContent = '—';
      nav.innerHTML = '<button class="btn btn-primary" onclick="SV.go(\'self-guide\')">开始自我评估</button>';
      foot.textContent = '';
      return;
    }
    diffEl.textContent = r.peersValid >= DATA.TH.totalUnlock ? r.diff : '—';
    if (r.peersValid < DATA.TH.totalUnlock) {
      lead.textContent = `已收到 ${r.peersValid} 份好友评价，至少 ${DATA.TH.totalUnlock} 份后解锁完整分析（可点"注入模拟好友"预览）。`;
    } else {
      lead.textContent = r.diff >= 50
        ? '你和他人眼中的你，差距相当明显。'
        : r.diff >= 25
          ? '你们眼中的你，有一些有意思的偏差。'
          : '你和他人对你的印象，整体相当一致。';
    }
    const items = [
      ['维度对比', '你 vs 他人的六个维度', 'result-dims'],
      ['乔哈里窗', '一致 / 盲区 / 隐藏区', 'result-johari'],
      ['圈层反差', '谁最像你，谁最不同', 'result-circles'],
      ['朋友标签', '他们给你的形容词', 'result-tags'],
      ['隐喻对照', '你选的 vs 他们选的', 'result-metaphor'],
      ['评价墙', '匿名印象碎片', 'result-wall']
    ];
    nav.innerHTML = items.map(it => `<a href="javascript:SV.go('${it[2]}')" class="rn-item">
      <span class="rn-ico">${NAV_ICONS[it[2]] || ''}</span>
      <span class="rn-text"><b>${it[0]}</b><span>${it[1]}</span></span>
      ${RN_ARROW}
    </a>`).join('');
    foot.textContent = `共 ${r.peersTotal} 份评价，有效 ${r.peersValid} 份。`;
    // 云端已配置 + 有短码 → 显示同步按钮
    if (window.STORE && STORE.enabled && currentSurveyId()) {
      foot.innerHTML += ' <button class="btn btn-ghost" onclick="SV.syncFromCloud()" style="margin-left:8px;font-size:12px;padding:5px 11px;display:inline-flex;align-items:center;gap:4px">🔄 从云端同步</button>';
    }
  }

  // ---------- 结果：维度雷达 + 逐维解读 ----------
  function renderDims() {
    const r = buildResult();
    const body = document.getElementById('dims-body');
    const ins = document.getElementById('dims-insight');
    const analysis = document.getElementById('dims-analysis');
    const radarWrap = document.getElementById('radar');
    if (!r || r.peersValid === 0) {
      body.innerHTML = emptyHTML('还没有好友评价');
      ins.innerHTML = ''; if (analysis) analysis.innerHTML = '';
      if (radarWrap) radarWrap.innerHTML = '';
      return;
    }
    // 哑铃明细（保留，作为精确数据视图）
    body.innerHTML = r.dims.map(d => {
      const sP = d.self / 5 * 100, pP = d.peer / 5 * 100;
      const lo = Math.min(sP, pP), w = Math.abs(sP - pP);
      const gapTxt = d.gap > 0 ? `他人更高 ${d.gap.toFixed(1)}` : d.gap < 0 ? `你更高 ${(-d.gap).toFixed(1)}` : '一致';
      return `<div class="db-row">
        <div class="db-name">${d.name}</div>
        <div class="db-track">
          <div class="gap-line" style="left:${lo}%;width:${w}%"></div>
          <div class="db-dot self" style="left:${sP}%"></div>
          <div class="db-dot peer" style="left:${pP}%"></div>
        </div>
        <div class="db-val">自 <b class="s">${d.self}</b> · 他 <b class="p">${d.peer}</b><br/>${gapTxt}</div>
      </div>`;
    }).join('');
    // 雷达图（自评=珊瑚 / 他评=深蓝，与哑铃图一致）
    buildRadar(r.dims);
    // 逐维度心理性解读（每个维度一段独立解读，不再只有一句话）
    if (analysis) analysis.innerHTML = r.dims.map(d => dimReadCard(d)).join('');
    // 顶部一句总结（轻量）
    ins.innerHTML = `<div class="card"><p class="note">${dimsOverview(r.dims)}</p><p class="note foot">注：5 分量表，差值 ≥ ${DATA.TH.epsilon} 视为有意义偏差。维度命名仅用于解释，作答时不展示。</p></div>`;
  }

  // 六维雷达图（SVG 多边形，0-5 → 0-1 归一化）
  function buildRadar(dims) {
    const svg = document.getElementById('radar');
    if (!svg) return;
    const cx = 160, cy = 150, R = 104, N = dims.length, ang = Math.PI * 2 / N;
    const pt = (i, r) => [cx + Math.cos(-Math.PI / 2 + i * ang) * r, cy + Math.sin(-Math.PI / 2 + i * ang) * r];
    const selfV = dims.map(d => d.self / 5), peerV = dims.map(d => d.peer / 5);
    let h = '';
    // 网格环
    [0.25, 0.5, 0.75, 1].forEach(g => {
      const pts = dims.map((_, i) => pt(i, R * g).join(',')).join(' ');
      h += `<polygon points="${pts}" fill="none" stroke="#e6dfd8" stroke-width="1"/>`;
    });
    // 轴线 + 维度标签
    dims.forEach((d, i) => {
      const [x, y] = pt(i, R);
      h += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e6dfd8" stroke-width="1"/>`;
      const [lx, ly] = pt(i, R + 15);
      const anchor = lx < cx - 4 ? 'end' : lx > cx + 4 ? 'start' : 'middle';
      h += `<text x="${lx}" y="${ly}" font-size="11.5" fill="#6c6a64" text-anchor="${anchor}" dominant-baseline="middle" font-family="Inter">${d.name}</text>`;
    });
    // 自评多边形（珊瑚）
    const selfPts = selfV.map((v, i) => pt(i, R * v).join(',')).join(' ');
    h += `<polygon id="polySelf" points="${selfPts}" fill="rgba(204,120,92,.22)" stroke="#cc785c" stroke-width="2"/>`;
    // 他评多边形（深蓝）
    const peerPts = peerV.map((v, i) => pt(i, R * v).join(',')).join(' ');
    h += `<polygon id="polyPeer" points="${peerPts}" fill="rgba(20,20,19,.10)" stroke="#141413" stroke-width="2"/>`;
    // 顶点
    selfV.forEach((v, i) => { const [x, y] = pt(i, R * v); h += `<circle cx="${x}" cy="${y}" r="2.6" fill="#cc785c"/>`; });
    peerV.forEach((v, i) => { const [x, y] = pt(i, R * v); h += `<circle cx="${x}" cy="${y}" r="2.6" fill="#181715"/>`; });
    svg.innerHTML = h;
    // 进场缩放（尊重减弱动效偏好）
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ps = document.getElementById('polySelf'), pp = document.getElementById('polyPeer');
    if (ps && pp && !reduce) {
      [ps, pp].forEach(p => { p.style.transformOrigin = cx + 'px ' + cy + 'px'; p.style.transform = 'scale(0)'; p.style.transition = 'transform .9s cubic-bezier(.34,1.4,.64,1)'; });
      requestAnimationFrame(() => requestAnimationFrame(() => { ps.style.transform = 'scale(1)'; pp.style.transform = 'scale(1)'; }));
    }
  }

  // 每维度人话解读文案（按数据方向选填）
  const DIM_GLOSS = {
    extra: {
      under: '别人比你更确定，你是那个在人群里主动暖场、带动气氛的人——你以为的"还行"，在旁人眼里其实很亮眼。',
      over: '你觉得自己挺外放，但别人感受到的可能更内敛。你心里那份热闹，未必都被接收到。',
      same: '外向性上你和他人印象同频：你觉得自己外放还是内敛，别人也这么看——这是你稳定的社交底色。'
    },
    emo: {
      under: '别人比你更觉得你其实挺稳的。你以为自己容易慌，身边人却没那么强的"你很情绪化"的印象。',
      over: '在旁人眼里，你比自己以为的更容易被情绪带着走；你以为的"我很稳"，他们没同等感受到。',
      same: '情绪稳定上你与他人看法一致：你觉得自己稳不稳，别人也这么感受。'
    },
    warm: {
      under: '别人比你更确定你是个好相处、让人想靠近的人——这份亲和力，比你自己承认的更被认可。',
      over: '你觉得自己挺暖，但别人接收到的亲近感可能没你预期那么强；也许你对外保留了分寸感。',
      same: '亲和力上你和他人同频：你觉得自己好不好相处，别人也认可。'
    },
    direct: {
      under: '别人比你更觉得你说话其实挺有分量，该直说的都说了——你心里的"我够直白"，他们读到了。',
      over: '你以为自己很 direct，别人其实没那么强的"被你直说"的感觉；你心里的直白，他们未必读得到。',
      same: '沟通直接度上你与他人一致：你以为的直白，别人也接收到了。'
    },
    order: {
      under: '别人比你更相信你做事是有谱、有节奏的——你以为的"我有点随"，在旁人眼里其实是条理。',
      over: '你觉得自己挺有规划，但别人看到的你更随性一些；你的条理可能更多藏在心里。',
      same: '条理性上你和他人同频：你心里的规划感，别人也看得到。'
    },
    rely: {
      under: '别人比你更相信你能把事办成、靠得住——"靠谱"是你被低估、却最坚实的底色。',
      over: '你觉得自己挺靠谱，但别人给你打的分没你自评那么高；你心里有数的部分，还没被看见。',
      same: '靠谱度上你和他人一致："靠得住"是你稳定被验证的自我形象。'
    }
  };
  const DIM_SRC = {
    under: 'Self-Serving Bias · 自我服务偏差：大脑天生把亮点外推、把不足外归因，于是你容易系统性低估自己真正被认可的部分。',
    over: 'Illusion of Transparency · 透明度错觉：你以为自己的紧张、不赞同都写在脸上、别人一定看穿；其实他们多半没注意到，于是你高估了"被看透"的程度。',
    same: 'Looking-glass Self · 镜中我：你的自我很大程度由他人的反馈拼成；这一维度你与他人的同频，是相对稳固的自我形象。'
  };
  function dimReadCard(d) {
    const eps = DATA.TH.epsilon;
    let kind, gloss, src, cls;
    if (d.gap > eps) { kind = '盲区 · 你低估了'; gloss = DIM_GLOSS[d.key].under; src = DIM_SRC.under; cls = 'blind'; }
    else if (d.gap < -eps) { kind = '隐藏区 · 你高估了'; gloss = DIM_GLOSS[d.key].over; src = DIM_SRC.over; cls = 'hidden'; }
    else { kind = '公开区 · 一致'; gloss = DIM_GLOSS[d.key].same; src = DIM_SRC.same; cls = 'open'; }
    const diffTxt = d.gap > eps ? `他人高 <b>+${d.gap.toFixed(1)}</b>` : d.gap < -eps ? `你高 <b>${(-d.gap).toFixed(1)}</b>` : '几乎一致';
    return `<div class="ann">
      <div class="at ${cls}">${kind}</div>
      <h4>${d.name}<span class="ann-val">自 ${d.self.toFixed(1)} · 他 ${d.peer.toFixed(1)} · ${diffTxt}</span></h4>
      <p>${gloss}</p>
      <div class="src">${src}</div>
    </div>`;
  }
  function dimsOverview(dims) {
    const eps = DATA.TH.epsilon;
    const blind = dims.filter(d => d.gap > eps).length;
    const hidden = dims.filter(d => d.gap < -eps).length;
    if (!blind && !hidden) return '六个维度上你和他人的评分都很接近，说明你的自我认知与外界反馈高度吻合。';
    const parts = [];
    if (blind) parts.push(`${blind} 个维度他人比你评价更高（你低估了自己）`);
    if (hidden) parts.push(`${hidden} 个维度你自评比他人高（他人没同等接收）`);
    return `认知差主要集中在：${parts.join('；')}。下面逐维度拆开看。`;
  }

  // ---------- 结果：乔哈里 ----------
  function renderJohari() {
    const r = buildResult();
    const body = document.getElementById('johari-body');
    const ins = document.getElementById('johari-insight');
    if (!r || r.peersValid === 0) { body.innerHTML = emptyHTML('还没有好友评价'); ins.innerHTML = ''; return; }
    const j = r.johari;
    const cells = {
      open:    { t: '公开区 · 共识',   d: '你和身边人对这些特质的看法高度一致——这是你稳定、可被验证的自我形象。' },
      blind:   { t: '盲区 · 被低估',   d: '别人比你更看重的闪光点。你习惯了低估它们，但周围人早已接收到。' },
      hidden:  { t: '隐藏区 · 你高估', d: '你给自己的评价，别人没同等接收到。可能没机会展现，也可能是自我滤镜。' },
      unknown: { t: '未知区 · 待发掘', d: '你和大家眼下都觉得普通的面向，也许藏着还没被发掘的可能。' }
    };
    const order = ['open', 'blind', 'hidden', 'unknown'];
    body.innerHTML = order.map((k, i) => {
      const c = cells[k];
      const tags = (j[k] || []).length
        ? j[k].map(t => '<span>' + t + '</span>').join('')
        : '<span style="opacity:.55">暂无维度</span>';
      return '<div class="jcell ' + k + '" style="animation-delay:' + (i * 0.08) + 's"><h4>' + c.t + '</h4><p>' + c.d + '</p><div class="tags">' + tags + '</div></div>';
    }).join('');
    // 注解（盲区与隐藏区·你错过的两部分）
    const blindN = j.blind.length, hiddenN = j.hidden.length;
    let txt, theory;
    if (blindN === 0 && hiddenN === 0) {
      txt = '六个维度都落在「公开区」，你和他人对你的印象高度一致——这张认知画像被很多人验证过。';
      theory = 'Johari Window · 乔哈里视窗（1955，Luft & Ingham）：公开区=双方都知道；盲区=你不知道但别人知道；隐藏区=你知道但别人不知道；未知区=双方都不知道。意识到前两者是人格成长的起点。';
    } else if (blindN && hiddenN) {
      txt = '落在「盲区」的维度有 ' + blindN + ' 个（' + j.blind.join('、') + '）：别人比你更看重，但你习惯了忽略。落在「隐藏区」的有 ' + hiddenN + ' 个（' + j.hidden.join('、') + '）：你很看重，却还没被接收到。这两格，正是"镜中我"最想递给你的部分。';
      theory = 'Johari Window · 乔哈里视窗：盲区与隐藏区是认知缝隙的来源。盲区常源于自我服务偏差（更易记住自己的好）；隐藏区过多人会显得有距离。';
    } else if (blindN) {
      txt = '落在「盲区」的维度有 ' + blindN + ' 个（' + j.blind.join('、') + '）——别人比你更看重，但你习惯了忽略。也许你对自己太苛刻了些。';
      theory = 'Blind Spot · 盲区：你不知道但别人知道的你。心理学中"自我服务偏差"让我们更倾向记住自己的好、忽略自己的亮点。';
    } else {
      txt = '落在「隐藏区」的维度有 ' + hiddenN + ' 个（' + j.hidden.join('、') + '）——你心里有数，但还没在关系里被看见。也许是时候把这些展示出来。';
      theory = 'Hidden Area · 隐藏区：你知道但别人不知道的你。弗洛伊德称之为"私密自我"，过多会让关系显得有距离。';
    }
    ins.innerHTML = '<div class="card ann"><div class="at" style="background:var(--coral-soft);color:var(--coral)">盲区与隐藏区 · 你错过的两部分</div><p>' + txt + '</p><p class="src">' + theory + '</p></div>';
  }

  // ---------- 结果：圈层 ----------
  function renderCircles() {
    const r = buildResult();
    const body = document.getElementById('circles-body');
    const heat = document.getElementById('heat-body');
    if (!r || r.peersValid === 0) { body.innerHTML = emptyHTML('还没有好友评价'); heat.innerHTML = ''; return; }
    const ca = r.circle;
    const allCircles = Object.keys(ca.matrix).filter(c => c !== '其他');
    const selfM = A.dimMeans(self.ratings);
    // 4 个圈层画像卡（原型 1:1 文案，关键词 .hl 珊瑚高亮）
    const icMap = { '家人/亲戚':'👨‍👩‍👧', '伴侣/至交':'💞', '普通朋友/同学':'🧑‍🤝‍🧑', '同事/合作方':'💼' };
    const profile = {
      '家人/亲戚': { line: '在你最放松的地方，他们看到<span class="hl">最真实的情绪起伏</span>——比同事更懂你的软肋，也比你自己承认的更"易燃"。', tags: ['熟悉','护短','看得到脆弱'] },
      '伴侣/至交': { line: '最尖锐也最宽容：既点破你<span class="hl">逃避冲突</span>的习惯，又最坚定地说你<span class="hl">靠谱</span>。', tags: ['懂你','直说','高信任'] },
      '普通朋友/同学': { line: '社交场上的你：<span class="hl">有趣、好相处</span>，但"深"的层面他们未必看到——你刻意维持的轻松形象很成功。', tags: ['好玩','随和','有距离感'] },
      '同事/合作方': { line: '工作人格最突出：<span class="hl">靠谱、有条理</span>，但 group 里你显得<span class="hl">不主动</span>——你以为的"直接"，他们几乎没感知到。', tags: ['专业','安静','低估存在感'] }
    };
    body.innerHTML = allCircles.map(c => {
      const cnt = peers.filter(p => p.circle === c && !A.flagLazy(p)).length;
      const p = profile[c] || { line: '', tags: [] };
      const ic = icMap[c] || '🙂';
      return '<div class="circle-card"><div class="ch"><div class="ic">' + ic + '</div><b>' + c + '</b><span class="cnt">n=' + cnt + '</span></div><div class="line">' + p.line + '</div><div class="tags">' + (p.tags || []).map(function (t) { return '<span>' + t + '</span>'; }).join('') + '</div></div>';
    }).join('');
    // 热力图：行=维度，列=[家人,伴侣,朋友,同事,总览]，cell 用正/负 Gap 着色（teal/coral）
    const shortMap = { '家人/亲戚':'家人', '伴侣/至交':'伴侣', '普通朋友/同学':'朋友', '同事/合作方':'同事' };
    const cols = allCircles.map(function (c) { return shortMap[c] || c.split('/')[0]; }).concat(['总览']);
    let h = '<div class="heat-grid">';
    h += '<div class="heat-row head"><div class="hdim"></div>' + cols.map(function (c, ci) { return '<div class="heat-cell" data-col="' + ci + '">' + c + '</div>'; }).join('') + '</div>';
    DATA.DIMS.forEach(function (d, i) {
      h += '<div class="heat-row" data-row="' + i + '"><div class="hdim">' + d.name + '</div>';
      cols.forEach(function (col, ci) {
        let g;
        if (col === '总览') {
          g = r.dims[i].peer - r.dims[i].self;
        } else {
          const fullC = allCircles.find(function (c) { return (shortMap[c] || c.split('/')[0]) === col; });
          const peerV = fullC ? (ca.matrix[fullC][d.key] || 0) : 0;
          g = (peerV - selfM[d.key]) * 5;
        }
        const pos = g >= 0;
        const mag = Math.min(Math.abs(g), 2.2) / 2.2;          // 0..1
        const a = (0.08 + mag * 0.78).toFixed(3);              // 透明度 8% → 86%
        const a2 = (parseFloat(a) * 0.85).toFixed(3);
        const bg = pos
          ? 'linear-gradient(135deg,rgba(93,184,166,' + a + ') 0%,rgba(140,209,194,' + a2 + ') 100%)'
          : 'linear-gradient(135deg,rgba(204,120,92,' + a + ') 0%,rgba(225,148,124,' + a2 + ') 100%)';
        const strong = parseFloat(a) > 0.42;
        const fg = strong ? '#fff' : 'var(--text)';
        const fz = (12 + mag * 4).toFixed(1);                  // 12→16px
        const barW = Math.min(100, Math.abs(g) / 2 * 100);
        const barC = strong ? 'rgba(255,255,255,.9)' : (pos ? 'rgba(93,184,166,.9)' : 'rgba(204,120,92,.9)');
        const mk = mag > 0.85 ? '<i class="mk"></i>' : '';
        const cls = 'heat-cell ' + (mag > 0.7 ? (pos ? 'strong-pos' : 'strong-neg') : '');
        h += '<div class="' + cls + '" data-col="' + ci + '" data-pos="' + (pos ? '1' : '-1') + '" data-mag="' + mag.toFixed(2) + '" style="background:' + bg + ';color:' + fg + '">';
        h += '<span class="v" style="font-size:' + fz + 'px">' + (g >= 0 ? '+' : '') + g.toFixed(2) + '</span>';
        h += '<span class="hb"><i style="width:' + barW.toFixed(0) + '%;background:' + barC + '"></i></span>';
        h += mk + '</div>';
      });
      h += '</div>';
    });
    h += '</div>';
    // 真实强度色阶图例：teal 100% → 50% → cream → 50% → coral 100%
    h += '<div class="heat-legend"><span class="lg-label">偏差强度</span><span class="lg-bar"></span><span class="lg-tick"><i></i>0</span><span class="lg-tick"><i></i>±1</span><span class="lg-tick"><i></i>±2+</span></div>';
    // best / worst
    const stat = allCircles.map(function (c) {
      let dev = 0; DATA.DIMS.forEach(function (d) { dev += Math.abs((ca.matrix[c][d.key] || 0) - selfM[d.key]); });
      return { c: c, m: dev / DATA.DIMS.length };
    });
    stat.sort(function (a, b) { return a.m - b.m; });
    const best = stat[0], worst = stat[stat.length - 1];
    const bestName = shortMap[best.c] || best.c, worstName = shortMap[worst.c] || worst.c;
    h += '<div class="heat-rank"><div class="rk best"><b>' + bestName + '</b><span>最懂你的圈层<br>画像偏差最小</span></div><div class="rk worst"><b>' + worstName + '</b><span>差异最大的圈层<br>画像反差最强</span></div></div>';
    h += '<div class="heat-note">绿＝他人比你评价更高（被低估的惊喜）；红＝你比他人评价更高（可能高估）。颜色越深，偏差越大。</div>';
    heat.innerHTML = h;
  }
  function shade(v) { // v:0-1
    // 珊瑚色热力：低分淡米白(贴近背景)、高分深珊瑚(主题色 cc785c)
    // 250,249,245 (#faf9f5) → 204,94,60 (#cc5e3c)
    const r = Math.round(250 - v * 46);
    const g = Math.round(249 - v * 155);
    const b = Math.round(245 - v * 185);
    return `rgb(${r},${g},${b})`;
  }
  function shadeFg(v) { // v:0-1 → 文字色：低 v 深蓝、高 v 白
    return v > 0.55 ? '#fff' : 'var(--navy)';
  }

  // ---------- 结果：标签 ----------
  function renderTags() {
    const body = document.getElementById('tags-body');
    const selfArr = (self && self.tags) || [];
    const validPeers = peers.filter(p => !A.flagLazy(p));
    const cnt = {};
    validPeers.forEach(p => (p.tags || []).forEach(t => cnt[t] = (cnt[t] || 0) + 1));
    const peerEntries = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
    if (!selfArr.length && !peerEntries.length) { body.innerHTML = emptyHTML('还没有标签数据'); return; }
    // 你选的 cloud：自评标签，深蓝 navy pill
    const selfSizes = [15, 14, 13, 13, 12, 12, 12];
    const cloudSelf = selfArr.map(function (t, i) {
      return '<span class="w self" style="font-size:' + (selfSizes[i] || 13) + 'px;animation-delay:' + (i * 0.07) + 's">' + t + '</span>';
    }).join('');
    // 他们选的 cloud：peer 标签按频次降序，米色 pill（compare 模式下 .peer 用 card 米色）
    const peerWords = peerEntries.map(function (e) { return e[0]; });
    const peerSizes = peerWords.map(function (_, i) { return 13 + (i % 3) * 2; });
    const cloudPeer = peerWords.map(function (t, i) {
      return '<span class="w peer" style="font-size:' + peerSizes[i] + 'px;animation-delay:' + (i * 0.06) + 's">' + t + '</span>';
    }).join('');
    // 总结句：被提到最多的 + 你独有的（对比）
    const topPeer = peerEntries[0];
    const onlySelf = selfArr.filter(function (t) { return !cnt[t]; });
    let leadWord;
    if (topPeer) {
      leadWord = '「' + topPeer[0] + '」被提到 <span>' + topPeer[1] + '</span> 次，是你最被认可的底色；';
      leadWord += onlySelf.length
        ? '<br/>而「' + onlySelf.join(' · ') + '」，几乎只出现在你自己的词典里。'
        : '<br/>你和他们眼里的你基本对上了。';
    } else {
      leadWord = '你选了「' + selfArr.join(' · ') + '」来描述自己。等朋友们来填，再看他们眼中的你。';
    }
    body.innerHTML =
      '<div class="cloud-sec">你选的</div>' +
      '<div class="cloud" id="cloudSelf">' + cloudSelf + '</div>' +
      '<div class="cloud-sec">他们选的</div>' +
      '<div class="cloud compare" id="cloudPeer">' + cloudPeer + '</div>' +
      '<div class="cloud-note">来自 ' + validPeers.length + ' 位评价者的印象词勾选汇总</div>' +
      '<div class="lead-word">' + leadWord + '</div>';
  }

  // ---------- 结果：隐喻 ----------
  function renderMetaphor() {
    const r = buildResult(); const body = document.getElementById('metcmp-body');
    if (!r || r.peersValid === 0) { body.innerHTML = emptyHTML('还没有好友评价'); return; }
    body.innerHTML = r.metaphor.map(m => {
      if (!m.self) return '';
      const circles = Object.keys(m.circles).map(c => {
        const diff = m.circles[c] !== m.self;
        return `<span class="ci ${diff ? 'diff' : ''}">${c}：${m.circles[c]}</span>`;
      }).join('');
      const insight = m.diffCount === 0
        ? '各圈层和你的选择一致，这个投射挺稳。'
        : `${m.diffCount} 个圈层和你选得不一样——他们眼里的你，和你的自我投射有偏差。`;
      return `<div class="met-cmp">
        <div class="top"><h3>${m.title}</h3></div>
        <div class="you">你选的是 <b>${m.self}</b>${m.selfWhy ? '（' + m.selfWhy + '）' : ''}</div>
        <div class="circles">${circles || '<span class="ci">暂无好友数据</span>'}</div>
        <div class="insight">${insight}</div>
      </div>`;
    }).join('');
  }

  // ---------- 结果：评价墙 ----------
  function renderWall() {
    const body = document.getElementById('wall-body');
    const valid = peers.filter(p => !A.flagLazy(p));
    if (!valid.length) { body.innerHTML = emptyHTML('还没有好友评价'); return; }
    // 匿名代号：按提交时间稳定排序 → 朋友1 / 朋友2…，绝不暴露用户名或 id
    const sorted = valid.slice().sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    body.innerHTML = sorted.map((p, i) => {
      const mets = DATA.METAPHORS.map(b => (p.metaphors || {})[b.key]).filter(Boolean);
      const metTxt = mets.map((x, k) => (k ? '<span class="x">·</span>' : '') + x).join('');
      const reason = (p.reasons && (p.reasons.SCENTS || p.reasons.ANIMALS || '')) || '';
      return `<div class="wc">
        <div class="who">朋友${i + 1} · ${p.circle} · 匿名</div>
        <div class="mets">${metTxt}</div>
        ${reason ? `<div class="why">「${reason}」</div>` : ''}
      </div>`;
    }).join('');
  }

  function emptyHTML(t) { return `<div class="empty"><div class="big">${t}</div><p class="note">完成自评并邀请朋友填写后，这里会有内容。</p></div>`; }

  // ---------- 方法论文档弹窗 ----------
  const MODALS = {
    diff: {
      title: '认知差异指数',
      body: `<p>这是你对自己的打分，与所有好友对你打分的平均值的差距综合度量。</p>
        <p>每个维度都算出「自评 − 他评」的差值，取绝对值后平均，再映射到 0–100。</p>
        <ul>
          <li><b>0–25</b>：你和他人眼中的你高度一致</li>
          <li><b>25–50</b>：有一些有意思的偏差</li>
          <li><b>50+</b>：差距相当明显，值得看看是哪些维度</li>
        </ul>
        <p>差值 ≥ ${DATA.TH.epsilon} 才被视为有意义偏差，避免被随机波动误导。</p>`
    },
    johari: {
      title: '乔哈里之窗',
      body: `<p>一张经典的自我认知四象限图。在这里，每个维度都会落入一个区域：</p>
        <ul>
          <li><b>公开区</b>：你和他人给出的分数很接近</li>
          <li><b>盲区</b>：他人给你打的分明显更高——你可能在无意中低估了自己</li>
          <li><b>隐藏区</b>：你自评比他人高——这一面你心里有数，但还没被关系看见</li>
        </ul>
        <p>本模型下每个维度都同时有自评与他评，所以「未知区」通常为空。</p>`
    },
    dims: {
      title: '维度哑铃图',
      body: `<p>六个维度不写在题目里——作答时你并不知道哪道题对应哪个维度，这是为了避免你顺着「社会期望」去修饰答案。</p>
        <p>每一行是一根哑铃：<span class="tag">珊瑚点</span> 是你的自评，<span class="tag">深蓝点</span> 是他人均值，两点之间的距离就是认知差。</p>
        <p>维度命名仅用于结果解释，测评过程中完全隐藏。</p>`
    },
    wall: {
      title: '评价墙',
      body: `<p>每一位完成填写的朋友，都会在这里留下一面小卡片。</p>
        <p>每张卡片聚合了一位朋友的五类隐喻印象：<span class="tag">味道</span><span class="tag">颜色</span><span class="tag">动物</span><span class="tag">季节</span><span class="tag">乐器</span>，以及一句他愿意留下的理由。</p>
        <p>所有评价完全匿名，TA 看不到是谁写的——你只看到陌生人眼中的你如何「散落成像」。</p>`
    }
  };
  function openModal(key) {
    const m = MODALS[key]; if (!m) return;
    const body = document.getElementById('modal-body');
    body.innerHTML = '<h3><svg class="spike" viewBox="0 0 24 24" aria-hidden="true"><use href="#spike"/></svg>' + m.title + '</h3>' + m.body;
    const modal = document.getElementById('modal');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    const modal = document.getElementById('modal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  // 点击涟漪反馈（按钮 + 结果导航卡片）
  document.addEventListener('click', e => {
    const btn = e.target.closest('.btn, .res-nav a');
    if (!btn || !btn.getBoundingClientRect) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const r = document.createElement('span');
    r.className = 'ripple';
    r.style.width = r.style.height = size + 'px';
    r.style.left = (e.clientX - rect.left - size / 2) + 'px';
    r.style.top = (e.clientY - rect.top - size / 2) + 'px';
    btn.appendChild(r);
    setTimeout(() => r.remove(), 600);
  });

  // ---------- 暴露 ----------
  window.SV = {
    go, back, startSelf, renderSelfQuiz, renderPeerQuiz,
    pickQuiz, quizPrev: (t) => quizPrev(t), quizNext: (t) => quizNext(t),
    selfQuizPrev: () => quizPrev('self'), selfQuizNext: () => quizNext('self'),
    peerQuizPrev: () => quizPrev('peer'), peerQuizNext: () => quizNext('peer'),
    toggleTag, saveSelfTags, pickMet, setReason, saveSelfMetaphor,
    renderPeerTags, togglePeerTag, savePeerTags,
    renderInvite, copyInvite,
    pickPeerCircle, peerStart, savePeerMetaphor,
    peerEnterOpen, peerEnterFromList,
    renderMine, openReeval, renameEval, copyEvalLink, setMyName,
    syncFromCloud,
    openModal, closeModal
  };

  // 底部结果切换栏：事件委托
  const tabbar = document.getElementById('tabbar');
  if (tabbar) tabbar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && b.dataset.view) go(b.dataset.view);
  });

  // 启动：根据 hash 进入对应视图
  // - #peer?s=xxxx → peer-land（已带短码，直接进入）
  // - #peer（不带 s=）→ peer-enter（让用户先输入/挑选邀请）
  // - 其他 → launch
  const startHash = location.hash || '';
  let startView;
  if (startHash.indexOf('#peer') === 0) {
    const m = startHash.match(/[?&]s=([a-z0-9]{4,16})/);
    startView = m ? 'peer-land' : 'peer-enter';
  } else {
    startView = 'launch';
  }
  go(startView);
})();
