// 内部依赖
import type { CreateEntity, UpdateEntity, ValidationField } from '@shared';
import { PG_UNIQUE_VIOLATION } from '../capture/capture.constant.js';
import type { QuestionItemDto, ThinkingStepDto } from './wrong-question.dto.js';
import {
  AUTO_CONFIRM_MIN_CONFIDENCE,
  QUESTION_DRAFT,
  QUESTION_INCOMPLETE,
  SOLUTION_SOURCE_AGENT,
  VERDICT_UNKNOWN,
  VERDICT_WRONG,
} from './wrong-question.constant.js';
import type {
  CauseTag,
  QuestionStatus,
  QuestionType,
  SolutionSource,
  Verdict,
} from './wrong-question.constant.js';
import type { QuestionOption, ThinkingStep } from './wrong-question.entity.js';

/**
 * 批量提交的逐题结果
 *
 * 契约见设计 §5：`[{ id, seq, status }]`，与请求里的 `items` **一一对应、同序**。
 */
export interface QuestionRef {
  /** 题目ID，注：未入库的题（题干不完整）为 0 */
  id: number;
  /** 图内题号 */
  seq: number;
  /**
   * 题目状态
   *
   * 注：既可能是库里的状态（`draft` 等），也可能是 `QUESTION_INCOMPLETE` ——
   * 后者只在响应里出现，库里永远不会有这一行
   */
  status: QuestionStatus | typeof QUESTION_INCOMPLETE;
}

/** 写入一条题目时需要的身份与审计信息 */
export interface QuestionWriteContext {
  /**
   * 来源图片ID
   *
   * 注：显式允许 `null` —— 纯文字录入（`POST /capture/text`）没有图片。
   * 实体列本身可空，这里的类型只是把"可以没有图"写进编译期。
   */
  imageId: number | null;
  /** 所属学生ID，注：来自 API Key */
  studentId: number;
  /** 请求日志ID */
  reqId: number;
  /** 操作时间 */
  at: number;
}

/** 创建审计列，注：只取数据列 —— 嵌入实体上的 `createLoad` 是加载钩子，写入时不存在 */
export type CreateColumns = Pick<CreateEntity, 'userId' | 'at'>;

/** 更新审计列，注：同上，`updateLoad` 是加载钩子 */
export type UpdateColumns = Pick<
  UpdateEntity,
  'userId' | 'operate' | 'operateId' | 'reqId' | 'at'
>;

/** 题目内容列，注：不含身份、状态与审计字段 */
export interface QuestionContent {
  /** 题型 */
  type: QuestionType;
  /** 题干 */
  stem: string;
  /** 题干 LaTeX */
  stemLatex: string;
  /** 选择题选项 */
  options: QuestionOption[] | null;
  /** 正确答案 */
  answer: string;
  /** 学生作答 */
  studentAnswer: string;
  /** 作答被划掉 */
  answerStruck: boolean;
  /** 题干是否完整，注：入库的一定是 true，`false` 的在服务层就被拦下 */
  complete: boolean;
  /** 判定 */
  verdict: Verdict;
  /** 知识点ID */
  nodeIds: string[];
  /** 错因标签 */
  causeTags: CauseTag[];
  /** 错误情况 */
  errorAnalysis: string;
  /** 正确解法 */
  solution: string;
  /** 解题思维链 */
  thinkingChain: ThinkingStep[] | null;
  /** 解析来源 */
  solutionSource: SolutionSource;
  /** 难度 */
  difficulty: number;
  /** 识别置信度 */
  confidence: number;
}

/** 新插入一行的写入列 */
export interface QuestionInsert extends QuestionContent {
  /** 所属学生ID */
  studentId: number;
  /** 来源图片ID，注：纯文字录入时为 null */
  imageId: number | null;
  /** 图内题号 */
  seq: number;
  /** 状态，注：默认 `draft`；自动确认时为 `confirmed` */
  status: QuestionStatus;
  /**
   * 下次复习时间
   *
   * 注：只在自动确认时出现 —— 确认后**次日**才进复习队列（与人工确认同一产品决策）。
   * 落 `draft` 的行不写这一列，保持实体默认值 0（待复习）。
   */
  nextReviewAt?: number;
  /** 创建信息 */
  create: CreateColumns;
  /** 更新信息 */
  update: UpdateColumns;
}

/**
 * 覆盖既有行的写入列
 *
 * ⚠️ **故意不含 `status` / `mastery` / `masterySource` / `reviewCount` / `lastReviewAt`**：
 * 这些是**学习进度**，不随"重新识别一次"回退。若一并覆盖，agent 重跑同一张图（很常见）
 * 会把已经 `confirmed` / `mastered` 的题打回 `draft`，家长确认过的进度凭空消失。
 * 进度只由确认 / 复习接口改（M3），不在这里。
 */
export interface QuestionUpdate extends QuestionContent {
  /** 更新信息 */
  update: UpdateColumns;
}

/**
 * 找出批内重复的题号
 *
 * 注：同一批里出现两个相同 `seq` 时，`(image_id, seq)` 唯一索引会让"后写覆盖先写"，
 * 请求里明明有两道不同的题，库里只剩一道且没有报错 —— 必须提前拒绝。
 * 也不能靠数据库报 23505：那会把"agent 传错了"伪装成"并发冲突"。
 *
 * @param items 提交的题目
 * @returns 逐字段原因，无重复时为空数组
 */
export function duplicateSeqFieldsOf(
  items: readonly { seq: number }[],
): ValidationField[] {
  /** 题号 → 首次出现的下标 */
  const firstIndex = new Map<number, number>();
  /** 逐字段原因 */
  const fields: ValidationField[] = [];
  items.forEach((item, index) => {
    const first = firstIndex.get(item.seq);
    if (first === undefined) {
      firstIndex.set(item.seq, index);
      return;
    }
    fields.push({
      field: `items.${index}.seq`,
      reason: `题号 ${item.seq} 与第 ${first + 1} 项重复`,
    });
  });
  return fields;
}

/**
 * 按题干是否完整拆分
 *
 * 注：`complete === false` 的题**不入库** —— 复习时看不懂残缺题干，
 * 它们进「待重拍」清单，由调用方在响应里标出来（见 `QUESTION_INCOMPLETE`）
 *
 * @param items 提交的题目
 * @returns 可入库的与待重拍的
 */
export function splitByComplete<T extends { complete: boolean }>(
  items: readonly T[],
): { accepted: T[]; skipped: T[] } {
  /** 可入库 */
  const accepted: T[] = [];
  /** 待重拍 */
  const skipped: T[] = [];
  for (const item of items) {
    if (item.complete) {
      accepted.push(item);
    } else {
      skipped.push(item);
    }
  }
  return { accepted, skipped };
}

/**
 * 这道题是否够格自动确认
 *
 * 三个条件同时成立才自动进「已确认」，其余一律留 `draft` 等人工复核：
 * 1. `complete` —— 题干完整（残缺题本来就不入库，这里是防御性判一遍）；
 * 2. `confidence >= 0.75` —— 识别够有把握；
 * 3. `verdict === wrong` —— **明确的错题**。判为 `right` / `unknown` 的不自动确认：
 *    前者不该进错题本，后者连"错没错"都没定，自动确认等于凭空造一条学习任务。
 *
 * @param item 提交的一道题
 * @returns 是否自动确认
 */
export function shouldAutoConfirm(
  item: Pick<QuestionItemDto, 'complete' | 'confidence' | 'verdict'>,
): boolean {
  return (
    item.complete &&
    (item.confidence ?? 0) >= AUTO_CONFIRM_MIN_CONFIDENCE &&
    item.verdict === VERDICT_WRONG
  );
}

/**
 * 取题目内容列
 *
 * 注：缺省值与实体列默认值保持一致，显式写出是为了让"agent 没给这一项"时的入库值
 * 在代码里可见 —— 只靠数据库默认值，读代码的人不知道最终存的是什么
 *
 * @param item 提交的一道题
 * @returns 内容列
 */
export function questionContentOf(item: QuestionItemDto): QuestionContent {
  return {
    type: item.type,
    stem: item.stem,
    stemLatex: item.stemLatex ?? '',
    options: item.options ?? null,
    answer: item.answer ?? '',
    studentAnswer: item.studentAnswer ?? '',
    answerStruck: item.answerStruck ?? false,
    complete: item.complete,
    verdict: item.verdict ?? VERDICT_UNKNOWN,
    nodeIds: item.nodeIds ?? [],
    causeTags: item.causeTags ?? [],
    errorAnalysis: item.errorAnalysis ?? '',
    solution: item.solution ?? '',
    thinkingChain: thinkingStepsOf(item.thinkingChain),
    solutionSource: item.solutionSource ?? SOLUTION_SOURCE_AGENT,
    difficulty: item.difficulty ?? 3,
    confidence: item.confidence ?? 0,
  };
}

/**
 * 把思维链 DTO 规范成入库形态
 *
 * 注 1：显式映射成纯对象，不直接把 DTO 实例塞进 jsonb —— 将来给 DTO 加属性或方法时，
 * 那些东西会跟着被序列化进库，而库里的形状应当只由实体接口决定。
 * 注 2：空数组一律落 `null`。前端只判 `chain?.length` 一处，不必区分"空数组"与"没有"。
 *
 * @param steps 提交的思维链
 * @returns 入库形态，无有效步骤时为 null
 */
export function thinkingStepsOf(
  steps: readonly ThinkingStepDto[] | undefined,
): ThinkingStep[] | null {
  if (!steps?.length) {
    return null;
  }
  /** 去掉空步骤：DTO 已拦过一遍，这里兜住未经管道的内部调用 */
  const cleaned = steps
    .map((step) => ({ title: step.title.trim(), detail: step.detail.trim() }))
    .filter((step) => step.title && step.detail);
  return cleaned.length ? cleaned : null;
}

/**
 * 组装新一行的写入列
 *
 * @param item 提交的一道题
 * @param context 身份与审计信息
 * @returns 插入列
 */
export function questionInsertOf(
  item: QuestionItemDto,
  context: QuestionWriteContext,
): QuestionInsert {
  return {
    studentId: context.studentId,
    imageId: context.imageId,
    seq: item.seq,
    ...questionContentOf(item),
    status: QUESTION_DRAFT,
    // 注：Key 通道没有登录用户，审计字段的用户ID记 0；归属看 studentId
    create: { userId: 0, at: context.at },
    update: {
      userId: 0,
      operate: 'create',
      operateId: 0,
      reqId: context.reqId,
      at: context.at,
    },
  };
}

/**
 * 组装覆盖既有行的写入列
 *
 * 注：不含 `status` 等学习进度列，原因见 `QuestionUpdate` 的注释
 *
 * @param item 提交的一道题
 * @param context 身份与审计信息
 * @returns 更新列
 */
export function questionUpdateOf(
  item: QuestionItemDto,
  context: QuestionWriteContext,
): QuestionUpdate {
  return {
    ...questionContentOf(item),
    update: {
      userId: 0,
      operate: 'update',
      operateId: 0,
      reqId: context.reqId,
      at: context.at,
    },
  };
}

/**
 * 是否唯一约束冲突
 *
 * 注：只把 23505 当"并发提交同一题"处理；其它数据库错误照常上抛，
 * 否则连接中断会被误报成"题目已入库"，而库里一行都没有
 *
 * @param error 捕获的异常
 * @returns 是否 PG 23505
 */
export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === PG_UNIQUE_VIOLATION;
}
