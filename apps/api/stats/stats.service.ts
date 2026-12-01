// 外部依赖
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, Repository } from 'typeorm';
// 内部依赖
import { canAccessStudent } from '../student/student.scope.js';
import { StudentService } from '../student/student.service.js';
import { KnowledgePointEntity } from '../knowledge/knowledge-point.entity.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import {
  knowledgeOf,
  overviewOf,
  type KnowledgeStats,
  type StatsOverview,
  type StatsRow,
} from './stats.aggregate.js';
import {
  STATS_DAYS_DEFAULT,
  type StatsKnowledgeQueryDto,
  type StatsOverviewQueryDto,
} from './stats.query.dto.js';

/**
 * 统计聚合服务
 *
 * 口径统一在 `stats.aggregate.ts` 的纯函数里，这里只负责三件事：
 * 1. **按 `scopeOf()` 圈定范围**（越权 404，与复习队列同口径）；
 * 2. 只取聚合需要的列（不拉题干、选项这些大字段）；
 * 3. 知识点编码补显示名。
 *
 * 注：聚合在应用层完成而不是 SQL `GROUP BY`。当前数据量是「一个家庭若干学生、几千道题」，
 * 一次取 6 个窄列足够快；换成 SQL 后 `unnest(node_ids)` 与空范围的处理会让单测只能靠真库。
 * 若题量上万再改成 SQL 聚合，接口形状不变。
 */
@Injectable()
export class StatsService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param knowledgeRepository 知识点存储器，注：只用来补显示名
   * @param studentSrv 学生服务，注：只借 `scopeOf()`
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    @InjectRepository(KnowledgePointEntity)
    private readonly knowledgeRepository: Repository<KnowledgePointEntity>,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 总览
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 掌握率、复习量等
   * @throws NotFoundException 显式指定了不可见的学生时抛出
   */
  async overview(
    userId: number,
    query: StatsOverviewQueryDto,
  ): Promise<StatsOverview> {
    /** 最近复习窗口 */
    const days = query.days ?? STATS_DAYS_DEFAULT;
    /** 原始行 */
    const rows = await this.rowsOf(userId, query.studentId);
    return overviewOf(rows, Date.now(), days);
  }

  /**
   * 知识点分布
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 按题目数降序的分布
   * @throws NotFoundException 显式指定了不可见的学生时抛出
   */
  async knowledge(
    userId: number,
    query: StatsKnowledgeQueryDto,
  ): Promise<KnowledgeStats> {
    /** 原始行 */
    const rows = await this.rowsOf(userId, query.studentId);
    /** 涉及的知识点编码 */
    const ids = Array.from(new Set(rows.flatMap((row) => row.nodeIds)));
    /** 编码 → 显示名 */
    const names = new Map<string, string>();
    if (ids.length) {
      const points = await this.knowledgeRepository.find({
        where: { id: In(ids) },
        select: { id: true, name: true },
      });
      for (const point of points) {
        names.set(point.id, point.name);
      }
    }
    return knowledgeOf(rows, names);
  }

  /**
   * 取聚合所需的错题行
   *
   * @param userId 当前用户ID
   * @param studentId 显式指定的学生
   * @returns 只含聚合列的错题
   * @throws NotFoundException 显式指定的学生不在可见范围内时抛出
   */
  private async rowsOf(
    userId: number,
    studentId?: number,
  ): Promise<StatsRow[]> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);
    /** 查询条件 */
    const where: FindOptionsWhere<WrongQuestionEntity> = {};
    if (studentId !== undefined) {
      // 注：显式筛不可见的学生 → 404，而不是返回全 0
      if (!canAccessStudent(scope, studentId)) {
        throw new NotFoundException('学生不存在');
      }
      where.studentId = studentId;
    } else if (!scope.all) {
      if (scope.studentIds.length === 0) {
        // 注：`IN ()` 在 PostgreSQL 里是语法错误，空范围必须短路
        return [];
      }
      where.studentId = In(scope.studentIds);
    }

    const rows = await this.questionRepository.find({
      where,
      select: {
        id: true,
        status: true,
        reviewCount: true,
        lastReviewAt: true,
        nextReviewAt: true,
        nodeIds: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      reviewCount: row.reviewCount,
      lastReviewAt: row.lastReviewAt,
      nextReviewAt: row.nextReviewAt,
      nodeIds: row.nodeIds ?? [],
    }));
  }
}
