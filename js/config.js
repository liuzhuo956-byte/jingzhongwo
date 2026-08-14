// js/config.js —— Supabase 环境配置（海外 REST 直连，匿名读写）
// ============================================================
// 上线真产品前的注意：
//   - 本项目 Supabase 建在海外节点；国内朋友「打开 + 提交」需能直连 *.supabase.co，
//     若连不上（DNS 污染 / TLS 重置）需挂代理/VPN，或改用国内后端（见下方注释块）。
//   - 密钥为 anon public key（前端可暴露，受 RLS 约束，仅开放匿名读写）。
//
// 留空则自动回退到本机 localStorage 演示模式（数据不跨设备）
// 之前的《腾讯云 CloudBase 配置指南.md》仍保留在根目录，需要国内后端时照做。
// ============================================================
// 当前项目：镜中我（project ref: iduddvsdjbdnattgdtcd，新加坡 ap-southeast-1）
window.APP_CONFIG = {
  SUPABASE_URL:  'https://iduddvsdjbdnattgdtcd.supabase.co',
  SUPABASE_ANON: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlkdWRkdnNkamJkbmF0dGdkdGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY3MTI3NDQsImV4cCI6MjEwMjI4ODc0NH0.fZPuKt6pl23wTFCqEEkXYxue8VawdhxUhJQo_ckWRI4',
  DEBUG:         false
};

/* ===== 想换回腾讯云 CloudBase（国内、零 VPN）时启用，无需可删 =====
window.APP_CONFIG = {
  TCB_ENV:     '',            // 控制台「环境总览」复制的环境 ID
  TCB_REGION: 'ap-shanghai',  // 须与新建环境时选的地域一致
  DEBUG:      false
};
// 同时把 js/store.js 换回 js/store.cloudbase.js（本仓库已备份该实现）
*/
