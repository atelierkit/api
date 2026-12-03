// 外部依赖
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, In, Not, Raw, Repository } from 'typeorm';
// 内部依赖
import { canAccessStudent } from '../student/student.scope.js';
import { StudentService } from '../student/student.service.js';
import {
  QUESTION_DISCARDED,
  QUESTION_DRAFT,
  type CauseTag,
  type QuestionStatus,
  type QuestionType,
  type SolutionSource,
  type Verdict,
} from './wrong-question.constant.js';
import {
  type QuestionOption,
  type ThinkingStep,
  WrongQuestionEntity,
} from './wrong-question.entity.js';
import { WrongQuestionQueryDto } from './wrong-question.query.dto.js';

/** 默认每页条数 */
const DEFAULT_PAGE_SIZE = 20;
/** 每页条数上限，注：与 `operate` / `req` 的列表保持一致 */
const MAX_PAGE_SIZE = 100;

/** 对外暴露的错题视图，注：不返回 `update` 元数据，避免把内部审计字段漏给前端 */
export interface WrongQuestionView {
  /** 题目ID */
  id: number;
  /** 所属学生ID */
  studentId: number;
  /** 来源图片ID（手动录入时为 null） */
  imageId: number | null;
  /** 图内题号（手动录入为 0） */
  seq: number;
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
  /** 学生作答原文 */
  studentAnswer: string;
  /** 作答是否被划掉 */
  answerStruck: boolean;
  /** 题干是否完整 */
  complete: boolean;
  /** 判定 */
  verdict: Verdict;
  /** 知识点ID */
  nodeIds: string[];
  /** 错因标签 */
  causeTags: CauseTag[];
  /** 难度 1–5 */
  difficulty: number;
  /** 识别置信度 0–1 */
  confidence: number;
  /**
   * 是否已有解析内容
   *
   * 注：列表接口**不返回**解析正文（`solution` 一条可达 8000 字，20 条就是 160 KB），
   * 只给这个布尔值供列表标「解析待补」；正文走详情接口。
   */
  hasAnalysis: boolean;
  /** 状态 */
  status: QuestionStatus;
  /** 掌握度 0–100 */
  mastery: number;
  /** 掌握度来源 */
  masterySource: string;
  /** 复习次数 */
  reviewCount: number;
  /** 最近复习时间（毫秒），0 表示从未复习 */
  lastReviewAt: number;
  /** 下次复习时间（毫秒），0 表示待复习 */
  nextReviewAt: number;
  /** 当前复习间隔（天） */
  intervalDays: number;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 更新时间（毫秒） */
  updatedAt: number;
}

/**
 * 错题详情视图
 *
 * 在列表视图之上补解析正文。拆成两个类型而不是一个：列表一次 20 条，
 * 把 `solution`（单条可达 8000 字）一起带出去会让响应膨胀十倍，而列表根本不用它 ——
 * 只需要 `hasAnalysis` 判断要不要提示「解析待补」。
 */
export interface WrongQuestionDetailView extends WrongQuestionView {
  /** 错误情况 */
  errorAnalysis: string;
  /** 正确解法 */
  solution: string;
  /** 解题思维链 */
  thinkingChain: ThinkingStep[] | null;
  /** 解析来源 */
  solutionSource: SolutionSource;
}

/**
 * 实体转视图
 *
 * 注：导出给复习模块复用 —— 复习卡片与错题详情必须同形，
 * 两边各写一份映射迟早会出现"详情有、卡片没有"的字段漂移。
 *
 * @param entity 错题实体
 * @returns 对外的错题视图
 */
export function toWrongQuestionView(
  entity: WrongQuestionEntity,
): WrongQuestionView {
  return {
    id: entity.id,
    studentId: entity.studentId,
    imageId: entity.imageId,
    seq: entity.seq,
    type: entity.type,
    stem: entity.stem,
    stemLatex: entity.stemLatex,
    options: entity.options,
    answer: entity.answer,
    studentAnswer: entity.studentAnswer,
    answerStruck: entity.answerStruck,
    complete: entity.complete,
    verdict: entity.verdict,
    nodeIds: entity.nodeIds,
    causeTags: entity.causeTags,
    difficulty: entity.difficulty,
    confidence: entity.confidence,
    hasAnalysis: Boolean(
      (entity.solution ?? '').trim() || (entity.errorAnalysis ?? '').trim(),
    ),
    status: entity.status,
    mastery: entity.mastery,
    masterySource: entity.masterySource,
    reviewCount: entity.reviewCount,
    lastReviewAt: entity.lastReviewAt,
    nextReviewAt: entity.nextReviewAt,
    intervalDays: entity.intervalDays,
    createdAt: entity.create?.at ?? 0,
    updatedAt: entity.update?.at ?? 0,
  };
}

/**
 * 实体转详情视图
 *
 * @param entity 错题实体
 * @returns 含解析正文的详情视图
 */
export function toDetailView(
  entity: WrongQuestionEntity,
): WrongQuestionDetailView {
  return {
    ...toWrongQuestionView(entity),
    errorAnalysis: entity.errorAnalysis,
    solution: entity.solution,
    thinkingChain: entity.thinkingChain,
    solutionSource: entity.solutionSource,
  };
}

/**
 * 错题查询服务（浏览器通道）
 *
 * 与 `WrongQuestionService`（agent 通道的批量入库）分开：两者的身份来源与失败语义完全不同 ——
 * 入库靠 API Key 定身份、失败要"可重试且幂等"；查询靠 JWT + `scopeOf()` 定范围、
 * 失败一律 404。混在一个类里会让"这条查询到底判没判权限"变得难以确认。
 *
 * 两条纪律（同 `StudentService`）：
 * 1. **所有查询都必须经过 `scopeOf()`**；
 * 2. **越权一律 404** —— 403 等于告诉对方"这道题存在但你看不到"。
 */
@Injectable()
export class WrongQuestionQueryService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param studentSrv 学生服务，注：只借它的 `scopeOf()`，不自己重写权限判定
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 错题列表（按可见范围过滤 + 服务端分页）
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 总条数与当前页数据
   * @throws NotFoundException 显式指定了不可见的学生时抛出
   */
  async list(
    userId: number,
    query: WrongQuestionQueryDto,
  ): Promise<{ total: number; data: WrongQuestionView[] }> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);

    /** 查询条件 */
    const where: FindOptionsWhere<WrongQuestionEntity> = {};
    if (query.studentId !== undefined) {
      // 注：显式筛某个学生时先判可见性。不这样做的后果是"看不见的学生返回空列表"，
      // 而空列表与"这个学生确实没有错题"无法区分
      if (!canAccessStudent(scope, query.studentId)) {
        throw new NotFoundException('学生不存在');
      }
      where.studentId = query.studentId;
    } else if (!scope.all) {
      if (scope.studentIds.length === 0) {
        // 注：`IN ()` 在 PostgreSQL 里是语法错误，空范围必须在这里短路
        return { total: 0, data: [] };
      }
      where.studentId = In(scope.studentIds);
    }

    if (query.status) {
      where.status = query.status;
    } else if (query.draft === false) {
      // 注：学生端只该看到“确认过”的题 —— 草稿是 agent 识别后还没人核对的内容
      where.status = Not(In([QUESTION_DRAFT, QUESTION_DISCARDED]));
    } else if (query.draft === true) {
      where.status = QUESTION_DRAFT;
    } else {
      // 注：默认不把丢弃的题混进清单 —— 丢弃是"看过了、不要了"，仍可按需显式查回
      where.status = Not(QUESTION_DISCARDED);
    }
    if (query.verdict) {
      where.verdict = query.verdict;
    }
    /** 题干关键字 */
    const keyword = (query.keyword ?? '').trim();
    if (keyword) {
      where.stem = ILike(`%${keyword}%`);
    }
    /** 知识点过滤，注：`node_ids` 是 text[]，用 `= ANY` 而不是 LIKE（避免 kp-1 命中 kp-10） */
    if (query.nodeId) {
      where.nodeIds = Raw((alias) => `:nodeId = ANY(${alias})`, {
        nodeId: query.nodeId,
      });
    }

    /** 页参数 */
    const pi = query.pi && query.pi > 0 ? query.pi : 1;
    const ps =
      query.ps && query.ps > 0
        ? Math.min(query.ps, MAX_PAGE_SIZE)
        : DEFAULT_PAGE_SIZE;

    /** 当前页数据与总条数 */
    const [rows, total] = await this.questionRepository.findAndCount({
      where,
      order: { id: 'DESC' },
      skip: (pi - 1) * ps,
      take: ps,
    });
    return { total, data: rows.map(toWrongQuestionView) };
  }

  /**
   * 错题详情
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @returns 错题视图
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出（两种情形同一个文案）
   */
  async show(userId: number, id: number): Promise<WrongQuestionDetailView> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);
    /** 题目 */
    const entity = await this.questionRepository.findOne({ where: { id } });
    if (!entity || !canAccessStudent(scope, entity.studentId)) {
      // 注：不存在与越权共用一条文案，避免"换个 ID 试探就能确认某道题存在"
      throw new NotFoundException('错题不存在');
    }
    return toDetailView(entity);
  }
}
