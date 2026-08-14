// js/auth.js —— 账号系统（Supabase Auth，用户名+密码，无需邮箱/手机验证）
// ============================================================
// 设计要点（与产品确认）：
//  - 账号仅用于「归属 / 鉴权」：谁创建的测评、谁提交的评价；
//  - 展示层全程匿名：好友以「朋友1 / 朋友2…」显示，绝不暴露用户名或 uid；
//  - 用 email 字段藏用户名（不可逆哈希）：注册/登录时 email =
//    sha256(用户名).slice(0,24) + '@sv.app'，
//    因此无需真实邮箱/短信验证，且支持中文/任意字符用户名；
//  - 用户输入的原始代号（可中文）存进 user_metadata.display_name，
//    弹窗/顶栏展示它；登录用的「邮箱」是不可逆哈希，外部不可见；
//  - 需在 Supabase 后台 Authentication → Providers → Email 关闭
//    「Confirm email」（否则注册后不会自动登录）；
//  - 登录态由 supabase-js 自动持久化到 localStorage，刷新不丢。
//
// 暴露 window.AUTH：init / isAuthed / user / open / close / submit /
//   toggleMode / logout / toggleMenu。
// 依赖：store.js 已创建客户端并挂在 STORE.sb（本文件直接使用它）。
// ============================================================
(function () {
  'use strict';
  const sb = (window.STORE && window.STORE.sb) || null;

  let user = null;       // 当前登录用户对象（含 email）
  let pending = null;    // 登录成功后要执行的回调（被路由保护拦下的动作）
  let mode = 'login';    // 'login' | 'register'

  const $ = function (id) { return document.getElementById(id); };
  function escapeHtml(s) {
    return (s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 用户名 → 不可逆哈希邮箱（避开真实邮箱收集 + 支持非 ASCII 用户名）
  // 必须满足：① 同一用户名 → 同一邮箱（保证登录能找回账号）
  //          ② local-part 为纯 ASCII（通过 Supabase 邮箱格式校验）
  //          ③ 不同用户名 → 不同邮箱（哈希足够长，碰撞概率忽略）
  async function deriveEmail(u) {
    if (!(window.crypto && window.crypto.subtle)) throw new Error('当前环境不支持 secure crypto，请用 HTTPS 或 localhost 打开');
    const enc = new TextEncoder().encode((u || '').trim().toLowerCase());
    const buf = await window.crypto.subtle.digest('SHA-256', enc);
    const hex = Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    return hex.slice(0, 24) + '@sv.app';
  }

  async function init() {
    if (!sb) { renderAccount(); return; } // 离线：无账号系统
    try {
      const { data } = await sb.auth.getSession();
      user = (data && data.session) ? data.session.user : null;
    } catch (e) { user = null; }
    renderAccount();
    sb.auth.onAuthStateChange(function (_event, session) {
      user = session ? session.user : null;
      renderAccount();
      if (user && typeof pending === 'function') {
        const fn = pending; pending = null;
        close();   // 先关弹窗，再执行被拦截的动作
        fn();
      } else if (user) {
        close();   // 登录成功但无待执行动作（手动登录）→ 关弹窗即可
      }
    });
  }

  function isAuthed() { return !!user; }
  function currentUser() { return user; }
  function displayName() {
    if (!user) return '';
    const meta = user.user_metadata || {};
    if (meta.display_name) return meta.display_name;
    const e = user.email || '';
    return e.replace(/@sv\.app$/, '') || '我';
  }

  // 打开登录/注册弹窗；可选传入登录成功后要执行的动作
  function open(action) {
    if (!sb) { alert('后端未连接，无法登录。请先配置 Supabase（config.js 填好 URL / anon key）。'); return; }
    pending = (typeof action === 'function') ? action : null;
    mode = 'login';
    syncMode();
    const m = $('auth-modal');
    if (m) { m.classList.add('open'); m.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; }
    const u = $('auth-user');
    if (u) setTimeout(function () { u.focus(); }, 60);
  }
  function close() {
    const m = $('auth-modal');
    if (m) { m.classList.remove('open'); m.setAttribute('aria-hidden', 'true'); }
    document.body.style.overflow = '';
    pending = null;
    clearErr();
  }
  function syncMode() {
    if ($('auth-title')) $('auth-title').textContent = (mode === 'login') ? '登录镜中我' : '注册镜中我';
    if ($('auth-sub')) $('auth-sub').textContent = (mode === 'login')
      ? '登录后即可创建测评、邀请好友、查看你的认知画像。'
      : '起个代号就行。无需邮箱 / 手机验证，密码至少 6 位。';
    if ($('auth-submit')) $('auth-submit').textContent = (mode === 'login') ? '登录' : '注册并登录';
    if ($('auth-toggle')) $('auth-toggle').textContent = (mode === 'login') ? '没有账号？去注册' : '已有账号？去登录';
    clearErr();
  }
  function toggleMode() { mode = (mode === 'login') ? 'register' : 'login'; syncMode(); }

  function showErr(msg) { const e = $('auth-err'); if (e) { e.textContent = msg; e.style.display = 'block'; } }
  function clearErr() { const e = $('auth-err'); if (e) e.style.display = 'none'; }

  function mapErr(e) {
    const m = (e && e.message ? e.message : '').toLowerCase();
    if (m.indexOf('invalid login') >= 0 || m.indexOf('email not confirmed') >= 0) return '用户名或密码不正确，或账号尚未验证。';
    if (m.indexOf('user already registered') >= 0) return '该用户名已被注册，请直接登录。';
    if (m.indexOf('password should be') >= 0 || m.indexOf('at least') >= 0) return '密码太短，至少 6 位。';
    return (e && e.message) || '操作失败，请重试。';
  }

  async function submit() {
    clearErr();
    const u = ($('auth-user').value || '').trim();
    const p = $('auth-pass').value || '';
    if (!u) { showErr('请填写用户名'); return; }
    if (!p || p.length < 6) { showErr('密码至少 6 位'); return; }
    if (!sb) { showErr('后端未连接'); return; }
    const btn = $('auth-submit');
    if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = '处理中…'; }
    // 用户名 → 不可逆 ASCII 哈希邮箱（支持中文，避开 Supabase 邮箱格式校验）
    let email;
    try { email = await deriveEmail(u); }
    catch (e) { showErr('浏览器安全功能不可用：' + (e.message || e)); return; }
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email: email, password: p });
        if (error) { showErr(mapErr(error)); return; }
      } else {
        // 注册时把用户输入的原始代号（可中文）存进 user_metadata，
        // 顶栏/弹窗都展示它；登录用的「邮箱」是不可逆哈希，外部不可见。
        const { data, error } = await sb.auth.signUp({
          email: email,
          password: p,
          options: { data: { display_name: u } }
        });
        if (error) { showErr(mapErr(error)); return; }
        // 若后台仍开启了「Confirm email」，注册成功但无 session → 提示去关闭
        if (!data || !data.session) {
          showErr('注册成功但未自动登录：请在 Supabase 后台 Authentication → Providers → Email 关闭「Confirm email」，再重新登录。');
          return;
        }
      }
      // 成功：onAuthStateChange 会触发，由它负责关弹窗并执行 pending 动作
    } catch (e) {
      showErr('出错了：' + (e && e.message ? e.message : e));
    } finally {
      if (btn) { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
    }
  }

  async function logout() {
    if (sb) { try { await sb.auth.signOut(); } catch (e) {} }
    user = null;
    renderAccount();
  }

  function renderAccount() {
    const area = $('account-area');
    if (!area) return;
    if (isAuthed()) {
      area.innerHTML =
        '<button class="acct-btn" onclick="AUTH.toggleMenu()">' + escapeHtml(displayName()) +
        ' <span class="caret">▾</span></button>' +
        '<div class="acct-menu" id="acct-menu" style="display:none">' +
        '<button onclick="AUTH.logout()">退出登录</button></div>';
    } else {
      area.innerHTML = '<button class="acct-btn login" onclick="AUTH.open()">登录 / 注册</button>';
    }
  }
  function toggleMenu() {
    const m = $('acct-menu');
    if (m) m.style.display = (m.style.display === 'none') ? 'block' : 'none';
  }

  window.AUTH = {
    init: init, isAuthed: isAuthed, user: currentUser, open: open, close: close,
    submit: submit, toggleMode: toggleMode, logout: logout, toggleMenu: toggleMenu
  };

  if (document.readyState !== 'loading') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
