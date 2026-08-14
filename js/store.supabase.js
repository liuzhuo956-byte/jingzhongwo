// js/store.js —— Supabase REST 客户端（匿名读写测评与好友评价）
// ============================================================
// 顶层 const 全部包在 IIFE 内，避免与 data.js 同名变量冲突。
// 暴露 window.STORE：enabled、createSurvey、saveSelf、loadSurvey、
//                            submitPeer、loadPeers、loadAll、shortId。
// 未配置密钥（config.js 留空）时 enabled=false，全部方法直接抛错，
// 前端会自动回退到 localStorage 演示模式。
// ============================================================
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const URL = CFG.SUPABASE_URL || '';
  const KEY = CFG.SUPABASE_ANON || '';
  const ENABLED = !!(URL && KEY && URL.indexOf('http') === 0 && (KEY.startsWith('ey') || KEY.startsWith('sb_')));

  function hdrs(extra) {
    const h = {
      'apikey': KEY,
      'Authorization': 'Bearer ' + KEY,
      'Content-Type': 'application/json'
    };
    if (extra) for (const k in extra) h[k] = extra[k];
    return h;
  }

  async function req(path, opts) {
    if (!ENABLED) throw new Error('STORE_DISABLED');
    if (CFG.DEBUG) console.log('[STORE]', opts.method || 'GET', path);
    const r = await fetch(URL + path, opts);
    const t = await r.text();
    let j; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
    if (!r.ok) {
      const err = new Error('HTTP ' + r.status + ': ' + (j && (j.message || j.error) || t || ''));
      err.status = r.status; err.body = j;
      throw err;
    }
    return j;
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

  // 创建一条测评记录，返回新生成的短码
  async function createSurvey() {
    const id = shortId();
    await req('/rest/v1/surveys', {
      method: 'POST',
      headers: hdrs({ 'Prefer': 'return=representation' }),
      body: JSON.stringify({ id })
    });
    return id;
  }

  // 把主人自评写回测评记录
  async function saveSelf(surveyId, selfData) {
    return req('/rest/v1/surveys?id=eq.' + encodeURIComponent(surveyId), {
      method: 'PATCH',
      headers: hdrs({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify({ owner_self: selfData })
    });
  }

  // 读取主人测评记录
  async function loadSurvey(surveyId) {
    const r = await req('/rest/v1/surveys?id=eq.' + encodeURIComponent(surveyId) +
      '&select=id,owner_self,created_at', {
      method: 'GET', headers: hdrs()
    });
    return (r && r[0]) || null;
  }

  // 好友提交一条匿名评价
  // 同设备重新评价 → 先按 (survey_id, respondent_id) 查已有行，存在则 PATCH、否则 POST，
  // 这样 owner 端不会因为重评出现重复行。
  async function submitPeer(surveyId, peer) {
    const body = {
      survey_id: surveyId,
      circle:    peer.circle    || '其他',
      ratings:   peer.ratings   || [],
      tags:      peer.tags      || [],
      metaphors: peer.metaphors || {},
      reasons:   peer.reasons   || {},
      seconds:   peer.seconds   || null,
      respondent_id: peer.respondent_id || null
    };
    try {
      if (peer.respondent_id) {
        const ex = await req('/rest/v1/responses?survey_id=eq.' + encodeURIComponent(surveyId) +
          '&respondent_id=eq.' + encodeURIComponent(peer.respondent_id) + '&select=id&limit=1',
          { method: 'GET', headers: hdrs() });
        if (ex && ex.length) {
          return req('/rest/v1/responses?id=eq.' + encodeURIComponent(ex[0].id), {
            method: 'PATCH', headers: hdrs({ 'Prefer': 'return=minimal' }), body: JSON.stringify(body)
          });
        }
      }
    } catch (e) { /* 查询失败则降级为插入 */ }
    return req('/rest/v1/responses', {
      method: 'POST',
      headers: hdrs({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify(body)
    });
  }

  // 拉取所有好友评价（按时间倒序）
  async function loadPeers(surveyId) {
    const r = await req('/rest/v1/responses?survey_id=eq.' + encodeURIComponent(surveyId) +
      '&select=circle,ratings,tags,metaphors,reasons,seconds,created_at&order=created_at.desc', {
      method: 'GET', headers: hdrs()
    });
    return r || [];
  }

  // 一次性拉取测评 + 所有好友评价
  async function loadAll(surveyId) {
    const [survey, peers] = await Promise.all([loadSurvey(surveyId), loadPeers(surveyId)]);
    return { survey: survey, peers: peers };
  }

  window.STORE = {
    enabled: ENABLED,
    createSurvey: createSurvey,
    saveSelf: saveSelf,
    loadSurvey: loadSurvey,
    submitPeer: submitPeer,
    loadPeers: loadPeers,
    loadAll: loadAll,
    shortId: shortId
  };
})();