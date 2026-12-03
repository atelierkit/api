// 外部依赖
import {
  AfterLoad,
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
// 内部依赖
import { CreateEntity, UpdateEntity } from '@shared';
import {
  QUESTION_DRAFT,
  SOLUTION_SOURCE_AGENT,
  TYPE_FILL,
  VERDICT_UNKNOWN,
  type CauseTag,
  type QuestionStatus,
  type QuestionType,
  type SolutionSource,
  type Verdict,
} from './wrong-question.constant.js';

/** 选择题选项 */
export interface QuestionOption {
  /** 选项键，如 A / B */
  key: string;
  /** 选项文本 */
  text: string;
}

/**
 * 思维链的一步
 *
 * 注：用结构化数组而不是一整段 Markdown，是为了将来复习时**分步展示** ——
 * 先只显示第一步、让学生想下一步该做什么，再展开对照。连续文本做不到这一点。
 */
export interface ThinkingStep {
  /** 这一步做什么，一句话 */
  title: string;
  /** 这一步怎么做、为什么这么做（含依据与易错点） */
  detail: string;
}

/**
 * 错题表（一道题一条）
 *
 * 三个设计要点：
 * 1. `image_id` 可空 —— 家长在后台手动录题时没有图片；
 * 2. `UNIQUE(image_id, seq)` —— 同一张图重复提交时**覆盖**而不是新增；
 *    PostgreSQL 的唯一索引不限制多个 NULL，所以手动录入的题（`image_id` 为空）不会互相冲突；
 * 3. 没有 `*_logs` 表 —— 题目状态变更频繁（复习每次都会改），全量日志会让表迅速膨胀；
 *    变更追溯走通用 `operates`，字段级历史确有需要时再补。
 */
@Entity('teach_wrong_questions')
@Index('uniq_teach_wrong_questions_seq', ['imageId', 'seq'], { unique: true })
// 注：复习取队列的主查询条件就是这三列（按学生 + 状态筛，再按到期时间排序），
// 单列索引在这里帮不上忙 —— PostgreSQL 会先按 student 圈范围，剩余部分仍要全扫
@Index('idx_teach_wrong_questions_due', [
  'studentId',
  'status',
  'nextReviewAt',
])
export class WrongQuestionEntity {
  /** 题目ID */
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: '题目ID' })
  id!: number;

  /** 所属学生ID */
  @Column({ type: 'int', name: 'student_id', comment: '所属学生ID' })
  @Index('idx_teach_wrong_questions_student')
  studentId!: number;

  /** 来源图片ID，注：手动录入时为空 */
  @Column({
    type: 'int',
    name: 'image_id',
    nullable: true,
    default: null,
    comment: '来源图片ID',
  })
  imageId!: number | null;

  /** 该图内的题号，注：手动录入时固定为 0 */
  @Column({ type: 'int', name: 'seq', default: 0, comment: '图内题号' })
  seq!: number;

  /** 题型（fill / choice / solve / judge） */
  @Column({ type: 'text', name: 'type', default: TYPE_FILL, comment: '题型' })
  type!: QuestionType;

  /** 题干纯文本 */
  @Column({ type: 'text', name: 'stem', default: '', comment: '题干' })
  stem!: string;

  /** 题干 LaTeX，注：公式题前端渲染用，与 `stem` 并存不替代 */
  @Column({
    type: 'text',
    name: 'stem_latex',
    default: '',
    comment: '题干 LaTeX',
  })
  stemLatex!: string;

  /** 选择题选项 */
  @Column({
    type: 'jsonb',
    name: 'options',
    nullable: true,
    default: null,
    comment: '选择题选项',
  })
  options!: QuestionOption[] | null;

  /** 正确答案 */
  @Column({ type: 'text', name: 'answer', default: '', comment: '正确答案' })
  answer!: string;

  /** 学生作答原文 */
  @Column({
    type: 'text',
    name: 'student_answer',
    default: '',
    comment: '学生作答',
  })
  studentAnswer!: string;

  /**
   * 学生作答是否被划掉
   *
   * 注：实测样本里第 1、3 题的作答都被红笔划掉了。若 OCR 照抄，
   * 会把一个**已作废的答案**当成学生的作答。这个标记同时是"学生自己发现答错"的信号。
   */
  @Column({
    type: 'bool',
    name: 'answer_struck',
    default: false,
    comment: '作答被划掉',
  })
  answerStruck!: boolean;

  /**
   * 题干是否完整
   *
   * 注：裁切必须**逐题判断** —— 整张图看上去完整，但单题可能被裁掉下半部分（实测 4(2)、8(3)）。
   * `false` 的题目不允许进 `confirmed`：复习时看不懂残缺题干，宁可留在"待重拍"。
   */
  @Column({
    type: 'bool',
    name: 'complete',
    default: true,
    comment: '题干是否完整',
  })
  complete!: boolean;

  /** 判定（right / wrong / unknown），注：来自红笔痕迹或学生说明 */
  @Column({
    type: 'text',
    name: 'verdict',
    default: VERDICT_UNKNOWN,
    comment: '判定',
  })
  verdict!: Verdict;

  /** 知识点ID列表 */
  @Column({
    type: 'text',
    name: 'node_ids',
    array: true,
    default: [],
    comment: '知识点ID',
  })
  nodeIds!: string[];

  /** 错因标签 */
  @Column({
    type: 'text',
    name: 'cause_tags',
    array: true,
    default: [],
    comment: '错因标签',
  })
  causeTags!: CauseTag[];

  /**
   * 错误情况：学生错在哪一步、为什么错
   *
   * 注 1：**不是**错因标签的展开。标签是分类（`calc` / `concept`），这里是定位到
   * 具体步骤的一句话证据（"因式分解后只取了正根，漏掉 x+1=0 这一支"）。
   * 注 2：可以为空 —— 图片信息不足时宁可留空、前端标「解析待补」，
   * 也不要逼 agent 编一段（DTO 因此不定为必填）。
   */
  @Column({
    type: 'text',
    name: 'error_analysis',
    default: '',
    comment: '错误情况',
  })
  errorAnalysis!: string;

  /** 正确解法（Markdown + LaTeX），含最终答案 */
  @Column({ type: 'text', name: 'solution', default: '', comment: '正确解法' })
  solution!: string;

  /**
   * 解题思维链
   *
   * 注：`null` 表示未生成（老数据或信息不足），空数组视为无效 —— 存 `null` 而不是 `[]`，
   * 前端只判 `if (chain?.length)` 一处，不必区分"空"与"没有"。
   */
  @Column({
    type: 'jsonb',
    name: 'thinking_chain',
    nullable: true,
    default: null,
    comment: '解题思维链',
  })
  thinkingChain!: ThinkingStep[] | null;

  /** 解析来源（agent / parent / teacher） */
  @Column({
    type: 'text',
    name: 'solution_source',
    default: SOLUTION_SOURCE_AGENT,
    comment: '解析来源',
  })
  solutionSource!: SolutionSource;

  /** 难度 1–5 */
  @Column({ type: 'int', name: 'difficulty', default: 3, comment: '难度' })
  difficulty!: number;

  /** 识别置信度 0–1，注：低于阈值时前端标黄提示复核 */
  @Column({
    type: 'real',
    name: 'confidence',
    default: 0,
    comment: '识别置信度',
  })
  confidence!: number;

  /** 状态（draft / confirmed / reviewing / mastered / discarded） */
  @Column({
    type: 'text',
    name: 'status',
    default: QUESTION_DRAFT,
    comment: '状态',
  })
  @Index('idx_teach_wrong_questions_status')
  status!: QuestionStatus;

  /** 掌握度 0–100 */
  @Column({ type: 'int', name: 'mastery', default: 0, comment: '掌握度' })
  mastery!: number;

  /** 掌握度来源（student / parent / admin / auto） */
  @Column({
    type: 'text',
    name: 'mastery_source',
    default: '',
    comment: '掌握度来源',
  })
  masterySource!: string;

  /** 复习次数 */
  @Column({
    type: 'int',
    name: 'review_count',
    default: 0,
    comment: '复习次数',
  })
  reviewCount!: number;

  /** 最近复习时间（毫秒），0 表示从未复习 */
  @Column({
    type: 'bigint',
    name: 'last_review_at',
    default: 0,
    comment: '最近复习时间',
  })
  lastReviewAt!: number;

  /**
   * 下次复习时间（毫秒）
   *
   * 注 1：`0` 表示**待复习**（未排期）。历史数据（M4 之前确认的题）与手动解锁都落在 0，
   * 复习队列把 0 当作「立即到期」，否则老题会因为缺省值永远排在队尾。
   * 注 2：新确认的题**不是** 0，而是「次日 0 点」——产品决策为「确认后次日到期」，
   * 避免刚录完就让孩子重做（见 M4 方案）。
   */
  @Column({
    type: 'bigint',
    name: 'next_review_at',
    default: 0,
    comment: '下次复习时间',
  })
  nextReviewAt!: number;

  /** 当前复习间隔（天），注：0 表示还没复习过 */
  @Column({
    type: 'int',
    name: 'interval_days',
    default: 0,
    comment: '复习间隔(天)',
  })
  intervalDays!: number;

  /**
   * 难度系数（SM-2 的 ease factor）
   *
   * 注：初值 2.5，夹在 1.3–2.8 —— 低于 1.3 间隔几乎不增长（题永远出不去），
   * 高于 2.8 一次「记住了」就能把间隔推到几个月（对错题不现实）
   */
  @Column({
    type: 'real',
    name: 'ease_factor',
    default: 2.5,
    comment: '难度系数',
  })
  easeFactor!: number;

  /** 遗忘次数（评为「忘记了」的次数） */
  @Column({ type: 'int', name: 'lapses', default: 0, comment: '遗忘次数' })
  lapses!: number;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;

  /** 长整型转数字 */
  @AfterLoad()
  loadNumbers() {
    this.lastReviewAt = this.lastReviewAt ? Number(this.lastReviewAt) : 0;
    this.nextReviewAt = this.nextReviewAt ? Number(this.nextReviewAt) : 0;
  }
}
