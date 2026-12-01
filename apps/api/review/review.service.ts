// 外部依赖
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  In,
  Raw,
  Repository,
} from 'typeorm';
// 内部依赖
import { canAccessStudent } from '../student/student.scope.js';
import { StudentService } from '../student/student.service.js';
import {
  QUESTION_CONFIRMED,
  QUESTION_MASTERED,
  QUESTION_REVIEWING,
} from '../wrong-question/wrong-question.constant.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import {
  toWrongQuestionView,
  type WrongQuestionView,
} from '../wrong-question/wrong-question.query.service.js';
import { masteryHintOf } from './review.schedule.js';
import type { ReviewQueueQueryDto } from './review.query.dto.js';

/** 默认每次取题数 */
const DEFAULT_QUEUE_LIMIT = 20;
/** 每次取题上限 */
const MAX_QUEUE_LIMIT = 50;

/** 复习卡片：与错题详情同形，额外带一个「可标记掌握」提示 */
export interface ReviewCardView extends WrongQuestionView {
  /** 是否提示「可以标记掌握了」，注：只是建议，标记仍需人工二次确认 */
  masteryHint: boolean;
}

/** 复习概览 */
export interface ReviewSummary {
  /** 今日到期（含逾期与待复习）的题数 */
  due: number;
  /** 已确认、尚未开始复习的题数 */
  confirmed: number;
  /** 复习中的题数 */
  reviewing: number;
  /** 已掌握的题数 */
  mastered: number;
}

/**
 * 复习队列服务
 *
 * 三条纪律：
 * 1. **取队列也要过 `scopeOf()`** —— 复习是最容易漏权限的入口：它按 `status` 取数，
 *    一旦忘了学生范围，家长就能复习到别人孩子的题；
 * 2. **越权 404**，与错题查询同一口径；
 * 3. **到期判断在 SQL 里做**（`next_review_at = 0 OR <= now`），不要先全量取回再在内存里筛 ——
 *    题量上来之后那是全表扫描。
 */
@Injectable()
export class ReviewService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param studentSrv 学生服务，注：只借 `scopeOf()`，不自己重写权限判定
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 今日复习队列
   *
   * 取数口径：`confirmed` / `reviewing`、题干完整、已到期。
   * 排序：到期时间升序（`0` 即历史待复习题排最前）→ 难度降序 → ID 升序。
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 队列与到期总数
   * @throws NotFoundException 显式指定了不可见的学生时抛出
   */
  async queue(
    userId: number,
    query: ReviewQueueQueryDto,
  ): Promise<{ total: number; data: ReviewCardView[] }> {
    /** 学生过滤条件，注：`null` 表示可见范围为空 */
    const studentFilter = await this.studentFilterOf(userId, query.studentId);
    if (studentFilter === null) {
      return { total: 0, data: [] };
    }

    /** 当前时刻 */
    const now = Date.now();
    /** 到期条件，注：0 是「待复习」，不是「永不到期」 */
    const due = Raw(
      (alias) => `(${alias} = 0 OR ${alias} <= :now)`,
      { now },
    );
    /** 取数条件 */
    const where: FindOptionsWhere<WrongQuestionEntity> = {
      ...studentFilter,
      status: In([QUESTION_CONFIRMED, QUESTION_REVIEWING]),
      complete: true,
      nextReviewAt: due,
    };
    /** 本次取题上限 */
    const take = this.limitOf(query.limit);

    /** 当前页与到期总数 */
    const [rows, total] = await this.questionRepository.findAndCount({
      where,
      order: { nextReviewAt: 'ASC', difficulty: 'DESC', id: 'ASC' },
      take,
    });
    return {
      total,
      data: rows.map((row) => ({
        ...toWrongQuestionView(row),
        masteryHint: masteryHintOf(row),
      })),
    };
  }

  /**
   * 复习概览（首页与菜单徽标用）
   *
   * @param userId 当前用户ID
   * @param studentId 学生ID，可选
   * @returns 各状态题数
   * @throws NotFoundException 显式指定了不可见的学生时抛出
   */
  async summary(
    userId: number,
    studentId?: number,
  ): Promise<ReviewSummary> {
    /** 学生过滤条件 */
    const studentFilter = await this.studentFilterOf(userId, studentId);
    if (studentFilter === null) {
      return { due: 0, confirmed: 0, reviewing: 0, mastered: 0 };
    }
    /** 当前时刻 */
    const now = Date.now();

    /** 四个计数并行取，注：都是走 `idx_teach_wrong_questions_due` 的窄查询 */
    const [due, confirmed, reviewing, mastered] = await Promise.all([
      this.questionRepository.count({
        where: {
          ...studentFilter,
          status: In([QUESTION_CONFIRMED, QUESTION_REVIEWING]),
          complete: true,
          nextReviewAt: Raw(
            (alias) => `(${alias} = 0 OR ${alias} <= :now)`,
            { now },
          ),
        },
      }),
      this.questionRepository.count({
        where: { ...studentFilter, status: QUESTION_CONFIRMED },
      }),
      this.questionRepository.count({
        where: { ...studentFilter, status: QUESTION_REVIEWING },
      }),
      this.questionRepository.count({
        where: { ...studentFilter, status: QUESTION_MASTERED },
      }),
    ]);
    return { due, confirmed, reviewing, mastered };
  }

  /**
   * 组装学生过滤条件
   *
   * @param userId 当前用户ID
   * @param studentId 显式指定的学生
   * @returns 过滤条件；`null` 表示可见范围为空（调用方直接返回空结果）
   * @throws NotFoundException 显式指定的学生不在可见范围内时抛出
   */
  private async studentFilterOf(
    userId: number,
    studentId?: number,
  ): Promise<FindOptionsWhere<WrongQuestionEntity> | null> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);
    if (studentId !== undefined) {
      // 注：显式筛不可见的学生 → 404，而不是空队列；空队列与“今天真的没有题”无法区分
      if (!canAccessStudent(scope, studentId)) {
        throw new NotFoundException('学生不存在');
      }
      return { studentId };
    }
    if (scope.all) {
      return {};
    }
    if (scope.studentIds.length === 0) {
      // 注：`IN ()` 在 PostgreSQL 里是语法错误，空范围必须在这里短路
      return null;
    }
    return { studentId: In(scope.studentIds) };
  }

  /**
   * 取题上限夹取
   *
   * @param limit 调用方传的上限
   * @returns 1–50 之间的上限
   */
  private limitOf(limit?: number): number {
    if (!limit || limit < 1) {
      return DEFAULT_QUEUE_LIMIT;
    }
    return Math.min(limit, MAX_QUEUE_LIMIT);
  }
}
