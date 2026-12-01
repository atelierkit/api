// 外部依赖
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
// 内部依赖
import { OperateService } from '@shared';
import { canAccessStudent } from '../student/student.scope.js';
import { StudentService } from '../student/student.service.js';
import {
  MASTERY_SOURCE_AUTO,
  QUESTION_CONFIRMED,
  QUESTION_DISCARDED,
  QUESTION_DRAFT,
  QUESTION_MASTERED,
  QUESTION_REVIEWING,
} from '../wrong-question/wrong-question.constant.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import { toWrongQuestionView } from '../wrong-question/wrong-question.query.service.js';
import type {
  ReviewResultDto,
  ReviewUnmasterDto,
} from './review.dto.js';
import { masterySourceOf } from './review.mastery.js';
import {
  masteryHintOf,
  nextSchedule,
  resetSchedule,
  statusAfterReview,
} from './review.schedule.js';
import type { ReviewCardView } from './review.service.js';

/** 可复习的状态 */
const REVIEWABLE = [QUESTION_CONFIRMED, QUESTION_REVIEWING];

/**
 * 复习结果与掌握标记
 *
 * 三条纪律：
 * 1. **先判范围再写**（`scopeOf()` + 越权 404），与查询同一口径；
 * 2. **每次写都带来源状态守卫**：复习带 `status IN (confirmed, reviewing)` 与 `reviewCount`，
 *    掌握带 `status IN (confirmed, reviewing)`，撤销带 `status = mastered`。
 *    `affected = 0` 即为并发冲突，不猜「大概是没人动过」；
 * 3. **普通复习不写操作日志**（每天几十条会把 `operates` 打满），
 *    只有 `master` / `unmaster` 这类状态变更才落日志。
 */
@Injectable()
export class ReviewResultService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param studentSrv 学生服务，注：只借 `scopeOf()`
   * @param operateSrv 操作日志服务，注：掌握 / 撤销掌握要可追溯
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    private readonly studentSrv: StudentService,
    private readonly operateSrv: OperateService,
  ) {}

  /**
   * 提交一次复习结果
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 评分与客户端看到的复习次数
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 状态不可复习、复习次数已变化或并发冲突时抛出
   */
  async review(
    userId: number,
    id: number,
    values: ReviewResultDto,
    reqId: number,
  ): Promise<ReviewCardView> {
    /** 当前题目 */
    const row = await this.rowOf(userId, id);
    this.assertReviewable(row);

    // 注：客户端看到的复习次数与库里不一致，说明这张卡片已经过期（另一台设备先提交过），
    // 继续写会把间隔算错。让前端刷新，而不是替它决定“谁对”
    if (row.reviewCount !== values.reviewCount) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }

    /** 本次复习时刻 */
    const now = Date.now();
    /** 新的调度 */
    const scheduled = nextSchedule(row, values.grade, now);
    /** 复习后的状态 */
    const status = statusAfterReview(row.status);

    /** 写库结果 */
    const result = await this.questionRepository.update(
      {
        id,
        status: In(REVIEWABLE),
        reviewCount: values.reviewCount,
      },
      {
        status,
        intervalDays: scheduled.intervalDays,
        easeFactor: scheduled.easeFactor,
        mastery: scheduled.mastery,
        masterySource: MASTERY_SOURCE_AUTO,
        lapses: scheduled.lapses,
        reviewCount: scheduled.reviewCount,
        lastReviewAt: scheduled.lastReviewAt,
        nextReviewAt: scheduled.nextReviewAt,
        update: {
          userId,
          operate: 'review',
          operateId: 0,
          reqId,
          at: now,
        },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.cardOf(id);
  }

  /**
   * 标记掌握（退出复习队列）
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param roles 当前用户的角色，注：来源由它推导，不接受前端传值
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 草稿 / 已丢弃或并发冲突时抛出
   */
  async master(
    userId: number,
    id: number,
    roles: string[],
    reqId: number,
  ): Promise<ReviewCardView> {
    /** 当前题目 */
    const row = await this.rowOf(userId, id);
    if (row.status === QUESTION_MASTERED) {
      // 幂等：重复标记返回当前数据
      return this.cardOf(id);
    }
    if (row.status === QUESTION_DISCARDED) {
      throw new ConflictException('题目已丢弃，无法标记掌握');
    }
    if (row.status === QUESTION_DRAFT) {
      throw new ConflictException('题目尚未确认，不能标记掌握');
    }

    /** 操作序号 */
    const operateId = await this.operateSrv.create(
      'wrong_question',
      'master',
      userId,
    );
    /** 操作时间 */
    const at = Date.now();
    /** 写库结果 */
    const result = await this.questionRepository.update(
      { id, status: In(REVIEWABLE) },
      {
        status: QUESTION_MASTERED,
        mastery: 100,
        masterySource: masterySourceOf(roles),
        update: {
          userId,
          operate: 'master',
          operateId,
          reqId,
          at,
        },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.cardOf(id);
  }

  /**
   * 撤销掌握（放回复习队列）
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 撤销原因
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 题目尚未掌握或并发冲突时抛出
   */
  async unmaster(
    userId: number,
    id: number,
    values: ReviewUnmasterDto,
    reqId: number,
  ): Promise<ReviewCardView> {
    /** 当前题目 */
    const row = await this.rowOf(userId, id);
    if (row.status === QUESTION_CONFIRMED) {
      // 幂等：已经不在“已掌握”，重复撤销返回当前数据
      return this.cardOf(id);
    }
    if (row.status !== QUESTION_MASTERED) {
      throw new ConflictException('题目尚未标记掌握');
    }

    /** 操作序号，注：撤销原因进操作日志备注 */
    const operateId = await this.operateSrv.create(
      'wrong_question',
      'unmaster',
      userId,
      values.note,
    );
    /** 重置后的调度 */
    const reset = resetSchedule();
    /** 操作时间 */
    const at = Date.now();
    /** 写库结果 */
    const result = await this.questionRepository.update(
      { id, status: QUESTION_MASTERED },
      {
        status: QUESTION_CONFIRMED,
        mastery: 0,
        masterySource: '',
        intervalDays: reset.intervalDays,
        easeFactor: reset.easeFactor,
        nextReviewAt: reset.nextReviewAt,
        update: {
          userId,
          operate: 'unmaster',
          operateId,
          reqId,
          at,
        },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.cardOf(id);
  }

  /**
   * 校验题目当前是否可复习
   *
   * @param row 题目
   * @throws ConflictException 不可复习时抛出
   */
  private assertReviewable(row: WrongQuestionEntity): void {
    if (!row.complete) {
      throw new ConflictException('题干不完整，请重拍后再复习');
    }
    if (row.status === QUESTION_MASTERED) {
      throw new ConflictException('题目已掌握，如需继续复习请先撤销掌握');
    }
    if (row.status === QUESTION_DISCARDED) {
      throw new ConflictException('题目已丢弃，无法复习');
    }
    if (row.status === QUESTION_DRAFT) {
      throw new ConflictException('题目尚未确认，不能复习');
    }
  }

  /**
   * 取当前可见的一道题
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @returns 题目实体
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   */
  private async rowOf(
    userId: number,
    id: number,
  ): Promise<WrongQuestionEntity> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);
    /** 题目 */
    const row = await this.questionRepository.findOne({ where: { id } });
    if (!row || !canAccessStudent(scope, row.studentId)) {
      throw new NotFoundException('错题不存在');
    }
    return row;
  }

  /**
   * 重新读出题目并转成复习卡片
   *
   * @param id 题目ID
   * @returns 复习卡片
   * @throws NotFoundException 题目在写入后被删除时抛出（实际不会发生，防御式处理）
   */
  private async cardOf(id: number): Promise<ReviewCardView> {
    /** 最新题目 */
    const row = await this.questionRepository.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException('错题不存在');
    }
    return {
      ...toWrongQuestionView(row),
      masteryHint: masteryHintOf(row),
    };
  }
}
