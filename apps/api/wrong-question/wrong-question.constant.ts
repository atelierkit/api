/**
 * 错题的状态（学习进度）
 *
 * 注：只有 `confirmed` 之后的题目参与掌握度统计；`draft` 是"agent 刚识别、人还没看"。
 */
export const QUESTION_DRAFT = 'draft';
/** 已确认入库 */
export const QUESTION_CONFIRMED = 'confirmed';
/** 复习中 */
export const QUESTION_REVIEWING = 'reviewing';
/** 已掌握 */
export const QUESTION_MASTERED = 'mastered';
/** 丢弃，注：不删行，保留可追溯 */
export const QUESTION_DISCARDED = 'discarded';
/** 题目状态取值 */
export const QUESTION_STATUSES = [
  QUESTION_DRAFT,
  QUESTION_CONFIRMED,
  QUESTION_REVIEWING,
  QUESTION_MASTERED,
  QUESTION_DISCARDED,
] as const;
/** 题目状态 */
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/**
 * 批量提交的**响应专用**状态：题干不完整，未入库（进「待重拍」清单）
 *
 * ⚠️ 它不是 `teach_wrong_questions.status` 的取值，库里永远不会出现这一行 ——
 * 只在 `POST /capture/:imageId/questions` 的返回里标记「这一项被服务端主动跳过了」。
 * 必须有它：只把跳过的题从数组里删掉，agent 无法区分「服务端按规则跳过」与
 * 「服务端少收了一题」，后者的表现是错题无声消失。
 */
export const QUESTION_INCOMPLETE = 'incomplete';

/**
 * 一次批量提交允许的最大题数
 *
 * 注：实测一页 6 题（设计 §12.1），50 是「整页 + 少量补拍」的上限；
 * 再大就该拆成多次提交 —— 单请求几百题会让一次校验失败重传整批
 */
export const QUESTION_BATCH_MAX = 50;

/** 题型：填空 */
export const TYPE_FILL = 'fill';
/** 题型：选择 */
export const TYPE_CHOICE = 'choice';
/** 题型：解答 */
export const TYPE_SOLVE = 'solve';
/** 题型：判断 */
export const TYPE_JUDGE = 'judge';
/** 题型取值 */
export const QUESTION_TYPES = [
  TYPE_FILL,
  TYPE_CHOICE,
  TYPE_SOLVE,
  TYPE_JUDGE,
] as const;
/** 题型 */
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** 判定：对 */
export const VERDICT_RIGHT = 'right';
/** 判定：错 */
export const VERDICT_WRONG = 'wrong';
/** 判定：无法判断（没有红笔痕迹，学生也没说） */
export const VERDICT_UNKNOWN = 'unknown';
/** 判定取值 */
export const VERDICTS = [
  VERDICT_RIGHT,
  VERDICT_WRONG,
  VERDICT_UNKNOWN,
] as const;
/** 判定 */
export type Verdict = (typeof VERDICTS)[number];

/**
 * 错因标签
 *
 * 注：**图片里没有错因**，只有对错。错因主要来自学生提交时那句补充说明
 * （"第 3 题我忘了一正一负"），由 agent 映射到下列标签，原话另存 `capture_images.note`。
 */
export const CAUSE_CONCEPT = 'concept';
/** 计算失误 */
export const CAUSE_CALC = 'calc';
/** 审题错误 */
export const CAUSE_READING = 'reading';
/** 粗心 */
export const CAUSE_CARELESS = 'careless';
/** 不会做 */
export const CAUSE_UNKNOWN = 'unknown';
/** 错因取值 */
export const CAUSE_TAGS = [
  CAUSE_CONCEPT,
  CAUSE_CALC,
  CAUSE_READING,
  CAUSE_CARELESS,
  CAUSE_UNKNOWN,
] as const;
/** 错因 */
export type CauseTag = (typeof CAUSE_TAGS)[number];

/** 掌握度来源：学生自评 */
export const MASTERY_SOURCE_STUDENT = 'student';
/** 掌握度来源：家长评定 */
export const MASTERY_SOURCE_PARENT = 'parent';
/** 掌握度来源：管理员代标记 */
export const MASTERY_SOURCE_ADMIN = 'admin';
/** 掌握度来源：按复习结果自动推算 */
export const MASTERY_SOURCE_AUTO = 'auto';
/** 掌握度来源取值 */
export const MASTERY_SOURCES = [
  MASTERY_SOURCE_STUDENT,
  MASTERY_SOURCE_PARENT,
  MASTERY_SOURCE_ADMIN,
  MASTERY_SOURCE_AUTO,
] as const;
/** 掌握度来源 */
export type MasterySource = (typeof MASTERY_SOURCES)[number];

/**
 * 解析来源：WorkBuddy agent 生成
 *
 * 注：默认值就是它 —— 错题解析的第一生产者永远是 agent，人工修订才改成下面两个。
 * 前端据此标注「AI 整理，仅供复习参考」，让人知道这段内容可以被质疑。
 */
export const SOLUTION_SOURCE_AGENT = 'agent';
/** 解析来源：家长修订 */
export const SOLUTION_SOURCE_PARENT = 'parent';
/** 解析来源：老师 / 家教修订 */
export const SOLUTION_SOURCE_TEACHER = 'teacher';
/** 解析来源取值 */
export const SOLUTION_SOURCES = [
  SOLUTION_SOURCE_AGENT,
  SOLUTION_SOURCE_PARENT,
  SOLUTION_SOURCE_TEACHER,
] as const;
/** 解析来源 */
export type SolutionSource = (typeof SOLUTION_SOURCES)[number];

/**
 * 错误情况的最大长度
 *
 * 注：只写「错在哪一步 + 一句话证据」，2–4 句足够。放开到几千字，
 * 结果是 agent 把整道题的解析又抄一遍，与 `solution` 重复。
 */
export const ERROR_ANALYSIS_MAX = 2000;

/**
 * 正确解法的最大长度
 *
 * 注：允许 Markdown + LaTeX，一页纸的完整解法通常不超过 2000 字，8000 留了余量；
 * 再长多半是 agent 把思维链也塞进来了 —— 那应该放进 `thinkingChain`。
 */
export const SOLUTION_MAX = 8000;

/** 思维链最多步骤数，注：超过 20 步通常是"每一步都拆成一句废话" */
export const THINKING_CHAIN_MAX_STEPS = 20;
/** 单步标题最大长度 */
export const THINKING_STEP_TITLE_MAX = 120;
/** 单步正文最大长度 */
export const THINKING_STEP_DETAIL_MAX = 4000;

/**
 * 自动确认的置信度门槛
 *
 * 注：`>= 0.75` 才直接进「已确认」。这个数不是拍出来的 —— 它要配合 agent 的
 * 输出规则看：agent 在信息不足时被要求把 confidence 压到 0.6 以下（设计 §6.2），
 * 门槛放在两者之间，才能让"看不清的题"稳定落到草稿、等人工复核。
 * 低于它不报错、也不丢，只是留在 `draft`。
 */
export const AUTO_CONFIRM_MIN_CONFIDENCE = 0.75;
