# 自我 · 他人 —— 响应式网站版

把"你眼中的我 vs 我眼中的自己"做成手机/电脑自适应的网页。
前端纯静态（HTML/CSS/JS，无外部依赖、无构建步骤），分析引擎与小程序版完全一致。

## 如何预览

**方式一：直接打开**
双击 `index.html` 用浏览器打开即可（推荐 Chrome / Edge / Safari）。
> 个别浏览器在 `file://` 下会限制 localStorage，若发现"刷新后数据丢失"，用方式二。

**方式二：本地服务器（最稳）**
```bash
cd 网站源码
python -m http.server 8000
# 浏览器打开 http://localhost:8000
```

## 功能流程

1. **自我评估**：18 题（6 维度，维度名隐藏） → 自选标签 → 5 类隐喻投射（味道/颜色/动物/季节/乐器，可留言）。
2. **生成专属链接**：把 `#peer` 链接发给朋友，他们匿名填写。
3. **好友填写**：选圈层 → 18 题（TA 视角） → 隐喻投射。
4. **结果**：差异指数 + 维度哑铃图 + 乔哈里窗 + 圈层反差/热力图 + 朋友标签云 + 隐喻对照 + 评价墙。
   - 点首页"我是来填评价的"或访问 `#peer` 进入好友通道。
   - 结果页有"注入模拟好友（演示）"按钮，一键填充跨圈层数据，直接看完整效果。

## 目录结构

```
网站源码/
├── index.html        # 全部视图骨架（单页切换）
├── styles.css        # Claude 风样式（米色/珊瑚/深蓝，手机优先响应式）
├── js/
│   ├── data.js       # 维度/题库/隐喻/圈层/阈值（window.DATA）
│   ├── analyze.js    # 结果驱动分析引擎（window.ANALYZE），已修正他评聚合 bug
│   └── app.js        # 路由 + 自评/邀请/好友填写/结果渲染
└── README.md
```

## 数据存储

- 当前为**纯前端演示**：自评与好友数据存在浏览器 `localStorage`（键 `sv_self` / `sv_peers`）。
- 好友数据只在本机可见，**不跨设备**。要真实收集，需接入后端（见下）。

## 下一步：接入真实后端（让好友跨设备填写）

推荐 **Supabase（免费 BaaS）**，最贴合"结构匿名"需求：
- 建两张表：`self_ratings`（自评）、`peer_responses`（好友，不存身份，仅存 circle + ratings + metaphors + 去重哈希）。
- 分享链接改为带 invite token：`index.html#peer?i=<token>`。
- 好友提交 → 写入 `peer_responses`；结果页按 token 聚合。
- 匿名去重逻辑沿用小程序技术方案：`response` 不存身份，去重哈希单独存。
- 前端部署到 Vercel / Netlify（拖文件夹即上线），无需审核。

> 完整后端 schema 与云函数设计见 `小程序源码/技术方案文档.md`（数据库/云函数部分可直接平移到 Supabase）。

## 与小程序版的关系

- `data.js` / `analyze.js` 由小程序 `utils/data.js`、`utils/analyze.js` 移植，逻辑一致。
- 修正了原 `analyze.js` 中 `computeDims` 他评均值"按题号下标当维度下标"的聚合 bug。
- UI（WXML/WXSS）改写为 HTML/CSS；云函数改写为 Supabase 表（待做）。
