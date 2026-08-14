// data.js —— 题库与静态数据（浏览器版，挂载到 window.DATA）
// 维度不向用户展示（隐藏维度名，避免社会期望偏差操纵自评），仅后台聚合用。

const DIMS = [
  { key: 'extra', name: '外向性' },
  { key: 'emo', name: '情绪稳定' },
  { key: 'warm', name: '亲和力' },
  { key: 'direct', name: '沟通直接度' },
  { key: 'order', name: '条理性' },
  { key: 'rely', name: '靠谱度' }
];

// 5 档量表
const SCALE = [
  { n: 1, t: '很不符合' },
  { n: 2, t: '不太符合' },
  { n: 3, t: '说不清' },
  { n: 4, t: '比较符合' },
  { n: 5, t: '非常符合' }
];

// 自评题：18 题 = 12 直接 + 6 情境（情境穿插、不按维度排列）
const SELF_Q = [
  { q: '在聚会里，我通常是那个主动热场的人。', dim: 'extra', scene: false },
  { q: '我享受并且主动发起和陌生人的闲聊。', dim: 'extra', scene: false },
  { q: '遇到突发状况，我很少慌乱失控。', dim: 'emo', scene: false },
  { q: '压力下我仍能保持思路清晰。', dim: 'emo', scene: false },
  { q: '身边的人觉得我容易亲近、好相处。', dim: 'warm', scene: false },
  { q: '新集体里，我比较容易和大家打成一片。', dim: 'warm', scene: false },
  { q: '有不同意见时，我会直接说出来。', dim: 'direct', scene: false },
  { q: '我不怕因为直说而让人有点不舒服。', dim: 'direct', scene: false },
  { q: '我的工作和生活通常很有计划。', dim: 'order', scene: false },
  { q: '面对杂乱，我会先整理再处理。', dim: 'order', scene: false },
  { q: '答应别人的事，我基本都能做到。', dim: 'rely', scene: false },
  { q: '我会主动把事情跟到位，不让人催。', dim: 'rely', scene: false },
  { q: '航班延误 6 小时，我仍能保持状态不受影响。', dim: 'emo', scene: true },
  { q: '同事方案有明显问题时，我会当面指出来。', dim: 'direct', scene: true },
  { q: '答应帮朋友取快递却忘了，我会一直惦记并主动补救。', dim: 'rely', scene: true },
  { q: '钥匙找不到了，我能比较快地按条理排查而不是乱翻。', dim: 'order', scene: true },
  { q: '电梯里遇到不太熟的邻居，我愿意主动点头寒暄。', dim: 'extra', scene: true },
  { q: '朋友找我倾诉时，我能接住他的情绪而不急着给建议。', dim: 'warm', scene: true }
];

// 他评题：与自评同维度、同措辞切换（"TA"）
const PEER_Q = [
  { q: '在聚会里，TA 通常是主动热场的那类人吗？', dim: 'extra', scene: false },
  { q: 'TA 会主动和陌生人闲聊、破冰吗？', dim: 'extra', scene: false },
  { q: '遇到突发状况，TA 很少慌乱失控吗？', dim: 'emo', scene: false },
  { q: '压力下 TA 仍能保持思路清晰吗？', dim: 'emo', scene: false },
  { q: '大家觉得 TA 容易亲近、好相处吗？', dim: 'warm', scene: false },
  { q: '新集体里，TA 容易和大家打成一片吗？', dim: 'warm', scene: false },
  { q: '有不同意见时，TA 会直接说出来吗？', dim: 'direct', scene: false },
  { q: 'TA 不怕因为直说而让人有点不舒服吗？', dim: 'direct', scene: false },
  { q: 'TA 的工作和生活通常很有计划吗？', dim: 'order', scene: false },
  { q: '面对杂乱，TA 会先整理再处理吗？', dim: 'order', scene: false },
  { q: '答应别人的事，TA 基本都能做到吗？', dim: 'rely', scene: false },
  { q: 'TA 会主动跟到位、不让人催吗？', dim: 'rely', scene: false },
  { q: '航班延误 6 小时，TA 仍能保持状态不受影响吗？', dim: 'emo', scene: true },
  { q: '同事方案有明显问题时，TA 会当面指出来吗？', dim: 'direct', scene: true },
  { q: '答应帮 TA 取快递却忘了，TA 会一直惦记并补救吗？', dim: 'rely', scene: true },
  { q: '钥匙找不到了，TA 能比较快地按条理排查吗？', dim: 'order', scene: true },
  { q: '电梯里遇到不太熟的邻居，TA 愿意主动点头寒暄吗？', dim: 'extra', scene: true },
  { q: '朋友找 TA 倾诉时，TA 能接住情绪而不急着给建议吗？', dim: 'warm', scene: true }
];

// 标签池（自评与他评共用）
const SELF_TAGS = ['靠谱', '温暖', '独立', '理性', '幽默', '安静', '直接', '细腻', '松弛', '有主见', '急性子', '慢热', '要强', '佛系'];

// 关系圈层（他评者自选；「其他」兜底，不出独立画像）
const CIRCLES = ['家人/亲戚', '伴侣/至交', '普通朋友/同学', '同事/合作方', '其他'];

/* ---------- 隐喻投射题（5 类，[名称, 主流联想]） ---------- */
const SCENTS = [
  ['海风', '自由开阔'], ['雨后泥土', '沉静治愈'], ['柑橘', '明亮活力'], ['木质香', '稳重可靠'],
  ['现磨咖啡', '清醒专注'], ['薄荷', '清爽直接'], ['阳光晒过的被子', '温暖安心'], ['青草', '质朴自然'],
  ['纸墨书香', '安静有内容'], ['糖果甜食', '甜·亲和'], ['篝火烟熏', '有故事感'], ['清晨露水', '干净克制']
];
const COLORS = [
  ['红', '热烈·有生命力'], ['橙', '温暖·外放'], ['黄', '明亮·乐观'], ['绿', '平和·生机'],
  ['蓝', '冷静·可靠'], ['紫', '神秘·有深度'], ['粉', '柔和·亲和'], ['白', '干净·纯粹'],
  ['黑', '独立·有边界'], ['大地色', '踏实·稳重']
];
const ANIMALS = [
  ['猫', '独立自在·有分寸'], ['狗', '忠诚热忱·黏人'], ['狐狸', '机敏灵活·有城府'], ['鹰', '锐利·有远见'],
  ['鹿', '敏感温柔·警觉'], ['熊', '稳重可靠·有力量'], ['海豚', '聪明亲和·会照顾人'], ['狮子', '有气场·主导'],
  ['兔子', '柔软·谨慎'], ['猫头鹰', '冷静·洞察'], ['马', '自由·有冲劲'], ['企鹅', '外冷内热·专一']
];
const SEASONS = [
  ['春', '萌发·轻盈·有新鲜感'], ['夏', '热烈·外放·能量满'], ['秋', '成熟·沉静·有内容'], ['冬', '内敛·清醒·有距离感']
];
const INSTRUMENTS = [
  ['钢琴', '清亮·经典·有结构'], ['大提琴', '温柔·深沉·有厚度'], ['吉他', '随性·亲和·好接近'],
  ['鼓', '有力量·直接·带动节奏'], ['小提琴', '细腻·敏感·有张力'], ['竖琴', '空灵·温柔·治愈'],
  ['小号', '明亮·有存在感·外放'], ['口琴', '质朴·随性·有故事']
];

// 隐喻模块配置（含主流联想词典），type 不进 Gap 体系
const METAPHORS = [
  { key: 'SCENTS', title: '味道', list: SCENTS },
  { key: 'COLORS', title: '颜色', list: COLORS },
  { key: 'ANIMALS', title: '动物', list: ANIMALS },
  { key: 'SEASONS', title: '季节', list: SEASONS },
  { key: 'INSTRUMENTS', title: '乐器', list: INSTRUMENTS }
];

// 圈层解锁门槛（技术方案 §10）
const TH = {
  totalUnlock: 3,     // 总览需 ≥3 份
  circleRough: 2,     // 单圈层 ≥2 出粗略画像
  circleFull: 3,      // 单圈层 ≥3 出完整画像
  johari: 3.0,        // 乔哈里象限阈值（Gap 方向分界）
  epsilon: 0.3,       // Gap 最小有意义偏差
  lazySameRatio: 0.85,// 敷衍识别：同分率阈值
  lazySeconds: 25      // 敷衍识别：单份最低作答秒数
};

window.DATA = {
  DIMS, SCALE, SELF_Q, PEER_Q, SELF_TAGS, CIRCLES,
  SCENTS, COLORS, ANIMALS, SEASONS, INSTRUMENTS, METAPHORS, TH
};
