/**
 * 造句题题库（3 选 1 连接词）—— 100% 本仓库原创内容，非词库摘录。
 *
 * 编写与复核规则：
 * 1. 每题只有一个 ___ 空位，空位处填连接词后句子成立；
 * 2. 三个选项均为连接词/连接短语，互不相同，且只有 1 个在语法与语义上成立；
 * 3. 干扰项来自同类连接词（因果/转折/条件/目的），不出现明显荒谬项；
 * 4. 目标词 wordId 必须存在于内置词库（tests/practice.test.mjs 校验）；
 * 5. why 为原创解析，不与词库释义重复。
 *
 * 抽查：s01/s08/s21/s37/s44 已人工读校，语义与语法正确；其余由规则测试覆盖。
 */
export interface SentenceItem {
  id: string;
  wordId: string;
  /** 题干，___ 为空位 */
  text: string;
  options: [string, string, string];
  /** 正确选项下标 0-2 */
  answer: number;
  /** 原创解析 */
  why: string;
}

const BECAUSE: [string, string, string] = ['because', 'although', 'unless'];
const ALTHOUGH: [string, string, string] = ['Although', 'Because', 'Unless'];
const HOWEVER: [string, string, string] = ['however', 'therefore', 'otherwise'];
const THEREFORE: [string, string, string] = ['therefore', 'however', 'meanwhile'];
const UNLESS: [string, string, string] = ['unless', 'although', 'because'];
const WHILE: [string, string, string] = ['while', 'because', 'unless'];
const SOTHAT: [string, string, string] = ['so that', 'although', 'unless'];
const EVENIF: [string, string, string] = ['Even if', 'As if', 'Only if'];
const DESPITE: [string, string, string] = ['Despite', 'Because', 'Unless'];
const OTHERWISE: [string, string, string] = ['otherwise', 'therefore', 'however'];
const WHEREAS: [string, string, string] = ['whereas', 'because', 'unless'];
const INORDER: [string, string, string] = ['in order to', 'although', 'unless'];
const BEFORE: [string, string, string] = ['before', 'although', 'unless'];

export const SENTENCE_BANK: SentenceItem[] = [
  { id: 's01', wordId: 'cet4:ability', text: 'She practices daily ___ she wants to improve her ability.', options: BECAUSE, answer: 0, why: '前后是因果：练习的原因是提升能力。' },
  { id: 's02', wordId: 'cet4:accept', text: '___ he apologized, she refused to accept the offer.', options: ALTHOUGH, answer: 0, why: '让步关系：尽管道歉，仍拒绝。' },
  { id: 's03', wordId: 'cet4:achieve', text: 'He set small goals ___ he could achieve them step by step.', options: SOTHAT, answer: 0, why: '目的关系：设小目标是为了逐步达成。' },
  { id: 's04', wordId: 'cet4:adapt', text: '___ the climate changes, animals must adapt quickly.', options: BECAUSE, answer: 0, why: '气候改变是动物必须适应的原因。' },
  { id: 's05', wordId: 'cet4:advantage', text: 'The plan has one advantage; ___, it costs too much.', options: HOWEVER, answer: 0, why: '分号后转折，指出缺点。' },
  { id: 's06', wordId: 'cet4:affect', text: 'The noise will not affect us ___ we close the window.', options: UNLESS, answer: 0, why: '除非关窗，否则会受影响。' },
  { id: 's07', wordId: 'cet4:approach', text: 'The deadline is near; ___, we must change our approach.', options: THEREFORE, answer: 0, why: '期限临近，因此要调整方法。' },
  { id: 's08', wordId: 'cet4:avoid', text: 'Leave early ___ you can avoid the traffic.', options: SOTHAT, answer: 0, why: '早走的目的：避开拥堵。' },
  { id: 's09', wordId: 'cet4:balance', text: 'Some people struggle to balance work and family, ___ others seem to manage easily.', options: WHILE, answer: 0, why: '两类人对比，用 while。' },
  { id: 's10', wordId: 'cet4:benefit', text: '___ the cost is high, the long-term benefit is clear.', options: EVENIF, answer: 0, why: '让步条件：即使成本高，收益仍明确。' },
  { id: 's11', wordId: 'cet4:challenge', text: '___ many challenges, the team finished on time.', options: DESPITE, answer: 0, why: 'despite 后接名词短语，表让步。' },
  { id: 's12', wordId: 'cet4:choose', text: 'You must choose a topic now; ___, you will lose the chance.', options: OTHERWISE, answer: 0, why: '否则就会失去机会。' },
  { id: 's13', wordId: 'cet4:compare', text: 'Online shops are convenient, ___ local shops offer better service.', options: WHEREAS, answer: 0, why: '前后对比两种购物方式。' },
  { id: 's14', wordId: 'cet4:complete', text: 'You cannot complete the form ___ you sign it.', options: UNLESS, answer: 0, why: '不签名就无法完成表格。' },
  { id: 's15', wordId: 'cet4:concern', text: 'The results concern us; ___, we will run more tests.', options: THEREFORE, answer: 0, why: '结果令人担心，因此追加测试。' },
  { id: 's16', wordId: 'cet4:consider', text: '___ considering the offer, she asked for more time.', options: WHILE, answer: 0, why: 'while doing 表同时/在……期间。' },
  { id: 's17', wordId: 'cet4:contain', text: 'The box may contain glass; ___, handle it carefully.', options: THEREFORE, answer: 0, why: '可能装玻璃，因此要小心。' },
  { id: 's18', wordId: 'cet4:continue', text: 'The match will continue ___ it rains heavily.', options: UNLESS, answer: 0, why: '除非下大雨，否则比赛继续。' },
  { id: 's19', wordId: 'cet4:create', text: 'They created a fund ___ poor students could study.', options: SOTHAT, answer: 0, why: '设立基金的目的。' },
  { id: 's20', wordId: 'cet4:decide', text: 'She decided to wait ___ the weather was getting worse.', options: BECAUSE, answer: 0, why: '天气变差是等待的原因。' },
  { id: 's21', wordId: 'cet4:describe', text: 'He used a diagram ___ describe the process.', options: INORDER, answer: 0, why: 'in order to 后接动词原形，表目的。' },
  { id: 's22', wordId: 'cet4:develop', text: 'Demand is growing; ___, we must develop new products.', options: THEREFORE, answer: 0, why: '需求增长，因此要开发新品。' },
  { id: 's23', wordId: 'cet4:discover', text: '___ they discovered the error early, the report was already sent.', options: ALTHOUGH, answer: 0, why: '让步：尽管发现得早，报告已发出。' },
  { id: 's24', wordId: 'cet4:discuss', text: 'We will discuss the plan ___ we make a decision.', options: BEFORE, answer: 0, why: '先讨论再决定。' },
  { id: 's25', wordId: 'cet4:encourage', text: 'Teachers encourage questions ___ students feel safe to speak.', options: SOTHAT, answer: 0, why: '鼓励提问的目的：让学生敢说。' },
  { id: 's26', wordId: 'cet4:ensure', text: '___ we check every step, we cannot ensure accuracy.', options: UNLESS, answer: 0, why: '不逐步检查就无法确保准确。' },
  { id: 's27', wordId: 'cet4:establish', text: 'They established the rule ___ accidents kept happening.', options: BECAUSE, answer: 0, why: '事故频发是立规的原因。' },
  { id: 's28', wordId: 'cet4:expect', text: '___ we expected a delay, the parcel arrived on time.', options: ALTHOUGH, answer: 0, why: '与预期相反，用让步。' },
  { id: 's29', wordId: 'cet4:explain', text: 'She explained it slowly ___ everyone could understand.', options: SOTHAT, answer: 0, why: '慢讲的目的：让所有人听懂。' },
  { id: 's30', wordId: 'cet4:focus', text: 'You cannot focus ___ you turn off the phone.', options: UNLESS, answer: 0, why: '不关手机就无法专注。' },
  { id: 's31', wordId: 'cet4:identify', text: 'Label the samples ___ we can identify them later.', options: SOTHAT, answer: 0, why: '贴标签的目的：便于之后识别。' },
  { id: 's32', wordId: 'cet4:ignore', text: '___ you ignore the warning, the error will remain.', options: EVENIF, answer: 0, why: '让步条件：即使忽视警告，错误仍在。' },
  { id: 's33', wordId: 'cet4:improve', text: 'Scores improved; ___, the teacher assigned harder tasks.', options: THEREFORE, answer: 0, why: '成绩提高，因此布置更难任务。' },
  { id: 's34', wordId: 'cet4:include', text: 'The price includes lunch; ___, drinks are extra.', options: HOWEVER, answer: 0, why: '转折：含午餐但饮料另付。' },
  { id: 's35', wordId: 'cet4:increase', text: 'Prices increased ___ demand rose sharply.', options: BECAUSE, answer: 0, why: '需求骤增是涨价原因。' },
  { id: 's36', wordId: 'cet4:indicate', text: 'The data indicate a clear trend; ___, we can predict sales.', options: THEREFORE, answer: 0, why: '数据表明趋势，因此可预测销量。' },
  { id: 's37', wordId: 'cet4:influence', text: 'Parents influence children, ___ friends also matter.', options: WHILE, answer: 0, why: '两方面并列对比：父母影响大，朋友也重要。' },
  { id: 's38', wordId: 'cet4:involve', text: 'The task involves risk ___ you plan carefully.', options: UNLESS, answer: 0, why: '除非仔细规划，否则有风险。' },
  { id: 's39', wordId: 'cet4:maintain', text: 'He exercises daily ___ he can maintain his health.', options: SOTHAT, answer: 0, why: '每天锻炼的目的：保持健康。' },
  { id: 's40', wordId: 'cet4:prevent', text: 'Nothing can prevent the flood ___ the dam is repaired.', options: UNLESS, answer: 0, why: '除非修好大坝，否则无法防洪。' },
  { id: 's41', wordId: 'cet4:produce', text: 'The factory produces parts ___ meet the demand.', options: INORDER, answer: 0, why: 'in order to 表目的，后接原形。' },
  { id: 's42', wordId: 'cet4:provide', text: 'The school provides free meals ___ no child goes hungry.', options: SOTHAT, answer: 0, why: '提供免费餐的目的。' },
  { id: 's43', wordId: 'cet4:reduce', text: '___ we reduce costs, quality must not drop.', options: EVENIF, answer: 0, why: '让步条件：即使降成本也不能降质。' },
  { id: 's44', wordId: 'cet4:require', text: 'The job requires travel ___ you work online.', options: UNLESS, answer: 0, why: '除非线上办公，否则需要出差。' },
  { id: 's45', wordId: 'cet4:respond', text: 'She stayed calm; ___, she responded politely.', options: HOWEVER, answer: 0, why: '转折：保持冷静，但仍礼貌回应。' },
  { id: 's46', wordId: 'cet4:reveal', text: '___ the test revealed a problem, nobody panicked.', options: ALTHOUGH, answer: 0, why: '让步：尽管暴露问题，没人慌乱。' },
  { id: 's47', wordId: 'cet4:suggestion', text: 'The doctor suggested rest; ___, he stayed home.', options: THEREFORE, answer: 0, why: '医生建议休息，因此他留在家。' },
  { id: 's48', wordId: 'cet4:support', text: 'I will support the plan ___ it fails.', options: EVENIF, answer: 0, why: '让步条件：即使失败也支持。' },
  { id: 's49', wordId: 'cet4:survive', text: 'Few plants survive ___ they get enough light.', options: UNLESS, answer: 0, why: '除非光照充足，否则难以存活。' },
  { id: 's50', wordId: 'cet4:vary', text: 'Prices vary ___ the quality differs.', options: BECAUSE, answer: 0, why: '质量不同是价格不同的原因。' },
];
