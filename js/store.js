// js/store.js —— Supabase 客户端（supabase-js v2，带登录态归属）
// ============================================================
// 顶层 const 全部包在 IIFE 内，避免与 data.js 同名变量冲突。
// 暴露 window.STORE：enabled / online / sb / createSurvey / saveSelf /
//   loadSurvey / submitPeer / loadPeers / loadAll / shortId / requireUid。
//
// 与旧版差异：
//  - 改用 supabase-js 客户端（window.supabase），不再手写 fetch；
//  - surveys 写入 owner_id、responses 写入 user_id（均取 auth.uid()），
//    配合后端 RLS 实现「数据归属于登录账号」；
//  - 展示层不依赖 user_id，匿名代号在 app.js 中按提交时间分配（朋友1/朋友2…）。
// 未配置密钥（config.js 留空）→ online=false，enabled=false，
// 前端会自动回退到 localStorage 演示模式（此时无需登录）。
// ============================================================
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const URL = CFG.SUPABASE_URL || '';
  const KEY = CFG.SUPABASE_ANON || '';
  const ONLINE = !!(window.supabase && URL && KEY && URL.indexOf('http') === 0 && (KEY.startsWith('ey') || KEY.startsWith('sb_')));

  // 创建全局客户端（登录态由 SDK 自动持久化到 localStorage）
  let sb = null;
  if (ONLINE) {
    sb = window.supabase.createClient(URL, KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
  }

  // 当前登录用户 id（写入归属列；未登录则抛 AUTH_REQUIRED）
  async function requireUid() {
    if (!sb) throw new Error('STORE_OFFLINE');
    const { data, error } = await sb.auth.getUser();
    if (error || !data.user) throw new Error('AUTH_REQUIRED');
    return data.user.id;
  }

  // 生成 8 位短码（去掉了 0/o/1/l 这 4 个易混字符，32^8 ≈ 1.1 万亿组合）
  function shortId() {
    const a = 'abcdefghijkmnopqrstuvwxyz23456789';
    const buf = new Uint8Array(8);
    const c = window.crypto || window.msCrypto;
    if (c && c.getRandomValues) c.getRandomValues(buf);
    else for (let i = 0; i < 8; i++) buf[i] = Math.floor(Math.random() * 256);
    let s = '';
    for (let i = 0; i < 8; i++) s += a[buf[i] % a.length];
    return s;
  }

  // 创建一条测评记录（归属当前登录用户），返回新生成的短码
  async function createSurvey() {
    const id = shortId();
    const owner_id = await requireUid();
    const { error } = await sb.from('surveys').insert({ id: id, owner_id: owner_id });
    if (error) throw error;
    return id;
  }

  // 把主人自评写回测评记录
  async function saveSelf(surveyId, selfData) {
    const { error } = await sb.from('surveys').update({ owner_self: selfData }).eq('id', surveyId);
    if (error) throw error;
    return true;
  }

  // 读取主人测评记录（仅本人可见，RLS 保证）
  async function loadSurvey(surveyId) {
    const { data, error } = await sb.from('surveys')
      .select('id,owner_self,created_at')
      .eq('id', surveyId)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  }

  // 好友提交一条评价（归属当前登录用户；同账号重评覆盖，不重复计数）
  async function submitPeer(surveyId, peer) {
    const user_id = await requireUid();
    const row = {
      survey_id:    surveyId,
      user_id:      user_id,
      circle:       peer.circle || '其他',
      ratings:      peer.ratings || [],
      tags:         peer.tags || [],
      metaphors:    peer.metaphors || {},
      reasons:      peer.reasons || {},
      seconds:      peer.seconds || null,
      respondent_id: peer.respondent_id || null
    };
    // 同账号之前评过 → 覆盖；否则新增
    const { data: ex } = await sb.from('responses')
      .select('id').eq('survey_id', surveyId).eq('user_id', user_id).limit(1).maybeSingle();
    if (ex && ex.id) {
      const { error } = await sb.from('responses').update(row).eq('id', ex.id);
      if (error) throw error;
      return ex.id;
    }
    const { data, error } = await sb.from('responses').insert(row).select('id').single();
    if (error) throw error;
    return data.id;
  }

  // 拉取某测评下的全部好友评价（仅测评主人可见，RLS 保证；不返回 user_id）
  async function loadPeers(surveyId) {
    const { data, error } = await sb.from('responses')
      .select('circle,ratings,tags,metaphors,reasons,seconds,created_at')
      .eq('survey_id', surveyId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  // 一次性拉取测评 + 所有好友评价
  async function loadAll(surveyId) {
    const [survey, peers] = await Promise.all([loadSurvey(surveyId), loadPeers(surveyId)]);
    return { survey: survey, peers: peers };
  }

  window.STORE = {
    enabled: ONLINE,
    online:  ONLINE,
    sb:      sb,
    createSurvey: createSurvey,
    saveSelf:     saveSelf,
    loadSurvey:   loadSurvey,
    submitPeer:   submitPeer,
    loadPeers:    loadPeers,
    loadAll:      loadAll,
    shortId:      shortId,
    requireUid:   requireUid
  };
})();
