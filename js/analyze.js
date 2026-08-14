// analyze.js —— 结果驱动分析引擎（纯函数，浏览器版，挂载到 window.ANALYZE）
// 输入真实作答数据，输出「结论 + 数据 + 理论脚注」，理论降为解释性脚注。
// IIFE 包裹：避免与 data.js 的顶层 const 重复声明（DIMS, METAPHORS, TH 都同名）。
;(function () {
  const D = window.DATA;
  if (!D || !D.DIMS) {
    console.error('[analyze.js] window.DATA 未就绪，分析引擎无法挂载');
    return;
  }
  const { DIMS, METAPHORS, TH } = D;

  // 把 18 题 ratings 聚合为 6 维均值（0-1 归一化）
  function dimMeans(ratings) {
    const sum = {}, cnt = {};
    DIMS.forEach(d => { sum[d.key] = 0; cnt[d.key] = 0; });
    (ratings || []).forEach((v, i) => {
      const key = D.SELF_Q[i].dim;
      sum[key] += v; cnt[key] += 1;
    });
    const out = {};
    DIMS.forEach(d => { out[d.key] = cnt[d.key] ? sum[d.key] / cnt[d.key] / 5 : 0; });
    return out;
  }

  // 每圈层每维均值
  function circleMatrix(peers) {
    const m = {};
    D.CIRCLES.forEach(c => {
      const ps = peers.filter(p => p.circle === c && !p.lazy);
      if (!ps.length) return;
      const merged = D.SELF_Q.map(() => []); // 18 题桶，索引=题号
      ps.forEach(p => (p.ratings || []).forEach((v, i) => merged[i].push(v)));
      m[c] = dimMeans(merged.map(arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0));
    });
    return m;
  }

  // 6 维 Gap（5 分制）—— 修正：他评按题号聚合后再 dimMeans，避免原版按维度下标取题的 bug
  function computeDims(selfRatings, peers) {
    const self = dimMeans(selfRatings);
    const valid = peers.filter(p => !p.lazy);
    if (!valid.length) {
      return DIMS.map(d => ({
        key: d.key, name: d.name,
        self: +(self[d.key] * 5).toFixed(2), peer: 0, gap: +(-self[d.key] * 5).toFixed(2)
      }));
    }
    // 先按题号把所有人评分求均值
    const perQ = D.SELF_Q.map(() => []);
    valid.forEach(p => (p.ratings || []).forEach((v, i) => perQ[i].push(v)));
    const peerMeanPerQ = perQ.map(arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    const peer = dimMeans(peerMeanPerQ);
    return DIMS.map(d => {
      const s = self[d.key] * 5, pv = peer[d.key] * 5;
      return { key: d.key, name: d.name, self: +s.toFixed(2), peer: +pv.toFixed(2), gap: +(pv - s).toFixed(2) };
    });
  }

  // 乔哈里四象限（MVP 即算即展示）
  // 说明：本数据模型下每个维度都同时有自评与他评分（双方均已觉察），故"未知区"严格为空；
  // 仅当未来引入「双方都低置信/低方差」的探测题时，才可能有维度落入未知区。
  function johari(dims) {
    const open = [], blind = [], hidden = [];
    dims.forEach(d => {
      if (d.gap > TH.epsilon) blind.push(d.name);
      else if (d.gap < -TH.epsilon) hidden.push(d.name);
      else open.push(d.name);
    });
    return { open, blind, hidden, unknown: [] };
  }

  // 圈层反差排名（数据驱动，非写死）
  function circleAnalysis(selfRatings, peers) {
    const self = dimMeans(selfRatings);
    const m = circleMatrix(peers);
    const stat = [];
    Object.keys(m).forEach(c => {
      if (c === '其他') return;
      let dev = 0; DIMS.forEach(d => dev += Math.abs(m[c][d.key] - self[d.key]));
      stat.push({ circle: c, dev: +(dev / DIMS.length).toFixed(3) });
    });
    stat.sort((a, b) => a.dev - b.dev);
    return { matrix: m, mostLike: stat[0] ? stat[0].circle : '', mostDiff: stat[stat.length - 1] ? stat[stat.length - 1].circle : '' };
  }

  // 隐喻对比分析（每类：你 vs 各圈层众数 + 分歧洞察）
  function metaphorAnalysis(selfM, peers) {
    const mode = (arr) => {
      const cnt = {}; arr.forEach(x => x && (cnt[x] = (cnt[x] || 0) + 1));
      let best = '', n = 0; Object.keys(cnt).forEach(k => { if (cnt[k] > n) { n = cnt[k]; best = k; } });
      return best;
    };
    return METAPHORS.map(b => {
      const find = b.list.find(x => x[0] === selfM[b.key]) || ['', ''];
      const circles = {};
      D.CIRCLES.forEach(c => {
        if (c === '其他') return;
        const vals = peers.filter(p => p.circle === c && !p.lazy).map(p => (p.metaphors || {})[b.key]).filter(Boolean);
        if (vals.length) circles[c] = mode(vals);
      });
      const diffs = Object.keys(circles).filter(c => circles[c] !== selfM[b.key]);
      return {
        key: b.key, title: b.title, self: selfM[b.key] || '', selfWhy: find[1] || '',
        circles, maxDiffCircle: diffs[0] || '', diffCount: diffs.length
      };
    });
  }

  // 差异指数 0-100
  function diffIndex(dims) {
    const meanAbs = dims.reduce((a, d) => a + Math.abs(d.gap), 0) / dims.length;
    return Math.min(100, Math.round(meanAbs / 4 * 100));
  }

  // 敷衍识别
  function flagLazy(peer) {
    const r = peer.ratings || [];
    if (r.length < 18) return true;
    const sec = peer.seconds || 0;
    if (sec && sec < TH.lazySeconds) return true;
    const same = r.filter(v => v === r[0]).length / r.length;
    if (same >= TH.lazySameRatio) return true;
    return false;
  }

  // 汇总（结果页直接消费）
  function build(selfRatings, peers, selfM) {
    const valid = peers.map(p => ({ ...p, lazy: flagLazy(p) }));
    const dims = computeDims(selfRatings, valid);
    return {
      dims,
      johari: johari(dims),
      circle: circleAnalysis(selfRatings, valid),
      metaphor: metaphorAnalysis(selfM || {}, valid),
      diff: diffIndex(dims),
      peersTotal: peers.length,
      peersValid: valid.filter(p => !p.lazy).length
    };
  }

  window.ANALYZE = { dimMeans, circleMatrix, computeDims, johari, circleAnalysis, metaphorAnalysis, diffIndex, flagLazy, build };
})();
