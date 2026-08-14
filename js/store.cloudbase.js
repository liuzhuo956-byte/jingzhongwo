// js/store.js —— 腾讯云 CloudBase（云开发）Web SDK 数据层（匿名读写测评与好友评价）
// ============================================================
// 顶层 const 全部包在 IIFE 内，避免与 data.js 同名变量冲突。
// 暴露 window.STORE：enabled、createSurvey、saveSelf、loadSurvey、
//                            submitPeer、loadPeers、loadAll。
// 依赖：index.html 在本文之前引入 CloudBase 全量 SDK（window.cloudbase）。
// 未配置环境ID（config.js 留空）或 SDK 未加载时 enabled=false，前端自动回退到 localStorage 演示模式。
//
// 数据模型（文档型数据库，两个集合）：
//   surveys  ：{ _id(自动), owner_self, created_at }        —— 一条测评（主人自评）
//   responses：{ _id(自动), survey_id, circle, ratings, tags, metaphors, reasons,
//                seconds, respondent_id, created_at }       —— 一条好友匿名评价
// 隔离靠 survey_id 分区（每条评价独立文档）；同设备重评按 (survey_id, respondent_id) upsert。
// 权限用集合级「所有用户可读写」（等同 Supabase anon RLS 全开），匿名核心不变。
// ============================================================
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const ENV = CFG.TCB_ENV || '';
  const REGION = CFG.TCB_REGION || 'ap-shanghai';
  const ENABLED = !!(ENV && window.cloudbase);

  let _app = null;
  let _db = null;
  let _authReady = null;     // Promise：匿名登录完成

  // 初始化 CloudBase + 匿名登录（只做一次）
  function ensureAuth() {
    if (_authReady) return _authReady;
    if (!window.cloudbase) {
      _authReady = Promise.reject(new Error('CloudBase SDK 未加载（检查 index.html 的 SDK script）'));
      return _authReady;
    }
    try {
      _app = window.cloudbase.init({ env: ENV, region: REGION });
      _db = _app.database();
    } catch (e) {
      _authReady = Promise.reject(e);
      return _authReady;
    }
    _authReady = _app.auth().signInAnonymously()
      .then(() => true)
      .catch(e => {
        console.warn('CloudBase 匿名登录失败：', e);
        throw e;
      });
    return _authReady;
  }

  // 统一取文档 id（兼容不同 SDK 版本返回 id / _id）
  function docId(res) {
    if (!res) return null;
    return (res.id != null) ? res.id : res._id;
  }

  // 创建一条测评记录，返回新生成的 _id（即分享链接里的 ?s= 短码）
  async function createSurvey() {
    await ensureAuth();
    const res = await _db.collection('surveys').add({
      data: { created_at: new Date().toISOString() }
    });
    const id = docId(res);
    if (!id) throw new Error('创建测评失败：未返回文档 id');
    return id;
  }

  // 把主人自评写回测评记录
  async function saveSelf(surveyId, selfData) {
    await ensureAuth();
    return _db.collection('surveys').doc(surveyId).update({
      data: { owner_self: selfData, updated_at: new Date().toISOString() }
    });
  }

  // 读取主人测评记录
  async function loadSurvey(surveyId) {
    await ensureAuth();
    try {
      const r = await _db.collection('surveys').doc(surveyId).get();
      return (r && r.data) ? r.data : null;
    } catch (e) {
      // 文档不存在时 SDK 可能抛错，视为 null
      return null;
    }
  }

  // 好友提交一条匿名评价（同设备重评 → upsert，避免 owner 端重复行）
  async function submitPeer(surveyId, peer) {
    await ensureAuth();
    const body = {
      survey_id:    surveyId,
      circle:       peer.circle    || '其他',
      ratings:      peer.ratings   || [],
      tags:         peer.tags      || [],
      metaphors:    peer.metaphors || {},
      reasons:      peer.reasons   || {},
      seconds:      peer.seconds   || null,
      respondent_id: peer.respondent_id || null,
      created_at:   new Date().toISOString()
    };
    // 先查是否已有同设备评价
    if (peer.respondent_id) {
      try {
        const ex = await _db.collection('responses')
          .where({ survey_id: surveyId, respondent_id: peer.respondent_id })
          .get();
        if (ex && ex.data && ex.data.length) {
          const existId = docId(ex.data[0]) || ex.data[0]._id;
          return _db.collection('responses').doc(existId).update({ data: body });
        }
      } catch (e) { /* 查询失败则降级为插入 */ }
    }
    return _db.collection('responses').add({ data: body });
  }

  // 拉取某测评的全部好友评价
  async function loadPeers(surveyId) {
    await ensureAuth();
    const r = await _db.collection('responses').where({ survey_id: surveyId }).get();
    return (r && r.data) ? r.data : [];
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
    loadAll: loadAll
  };
})();
