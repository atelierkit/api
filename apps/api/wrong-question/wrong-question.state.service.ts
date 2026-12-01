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
import { QUESTION_DRAFT } from './wrong-question.constant.js';
import {
  WrongQuestionDiscardDto,
  WrongQuestionUpdateDto,
} from './wrong-question.dto.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import {
  WrongQuestionQueryService,
  type WrongQuestionView,
} from './wrong-question.query.service.js';
import { startOfNextDay } from '../review/review.schedule.js';
import { planTransition, sourceStatusesOf } from './wrong-question.state.js';

/**
 * 把修正内容转成待写入的列
 *
 * 注：不用 `{ ...values }` —— 展开 DTO 实例会丢原型（lint 会报 `no-misused-spread`），
 * 更要紧的是它会把"请求体里恰好同名的任意字段"一并写进库。逐字段列出，
 * 写哪些列就一目了然，将来加字段也不会意外带出 `studentId` 这类不可改的列。
 *
 * @param values 修正内容
 * @returns 只含已传字段的列集合
 */
function patchOf(values: WrongQuestionUpdateDto) {
  return {
    ...(values.type === undefined ? {} : { type: values.type }),
    ...(values.stem === undefined ? {} : { stem: values.stem }),
    ...(values.stemLatex === undefined ? {} : { stemLatex: values.stemLatex }),
    ...(values.options === undefined ? {} : { options: values.options }),
    ...(values.answer === undefined ? {} : { answer: values.answer }),
    ...(values.studentAnswer === undefined
      ? {}
      : { studentAnswer: values.studentAnswer }),
    ...(values.answerStruck === undefined
      ? {}
      : { answerStruck: values.answerStruck }),
    ...(values.verdict === undefined ? {} : { verdict: values.verdict }),
    ...(values.nodeIds === undefined ? {} : { nodeIds: values.nodeIds }),
    ...(values.causeTags === undefined ? {} : { causeTags: values.causeTags }),
    ...(values.difficulty === undefined
      ? {}
      : { difficulty: values.difficulty }),
    ...(values.confidence === undefined
      ? {}
      : { confidence: values.confidence }),
  };
}

/**
 * 错题状态与内容变更（浏览器通道）
 *
 * 三条纪律：
 * 1. **先判范围再写**（`scopeOf()` + 越权 404），与查询服务同一口径 —— 漏一处就是越权写；
 * 2. **状态判定与写库分两步**：`planTransition()` 决定"能不能做"，UPDATE 的 `WHERE`
 *    再带一次状态守卫，`affected = 0` 视为并发冲突。只看前一步的话，两个请求
 *    同时 confirm 会双双通过检查、后写覆盖先写；
 * 3. **幂等优先**：重复 confirm / discard 返回当前数据（200），不报错 —— 前端重试与
 *    agent 重放是常态，把它们变成 409 只会制造无意义的告警。
 */
@Injectable()
export class WrongQuestionStateService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param studentSrv 学生服务，注：只借 `scopeOf()`，不自己重写权限判定
   * @param operateSrv 操作日志服务，注：丢弃原因写进 `operates.remark`
   * @param querySrv 查询服务，注：变更后统一用它出视图，保证与列表/详情同一形状
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    private readonly studentSrv: StudentService,
    private readonly operateSrv: OperateService,
    private readonly querySrv: WrongQuestionQueryService,
  ) {}

  /**
   * 修正草稿字段
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 题目不是草稿时抛出
   */
  async update(
    userId: number,
    id: number,
    values: WrongQuestionUpdateDto,
    reqId: number,
  ): Promise<WrongQuestionView> {
    /** 当前题目 */
    const entity = await this.rowOf(userId, id);
    if (entity.status !== QUESTION_DRAFT) {
      // 注：确认之后内容即为"家长看过并认可"的事实，改它会让已确认的题目与当时的判断脱节。
      // 确需修正就丢弃后重新录入 —— 那是一次有记录的决定，而不是静默改写历史。
      throw new ConflictException('只有草稿状态的题目可以修改');
    }
    /** 操作时间 */
    const at = Date.now();
    /** 写库结果 */
    const result = await this.questionRepository.update(
      { id, status: QUESTION_DRAFT },
      {
        ...patchOf(values),
        update: { userId, operate: 'update', operateId: 0, reqId, at },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.querySrv.show(userId, id);
  }

  /**
   * 确认入库（此后参与掌握度统计）
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 题干不完整、已丢弃或并发冲突时抛出
   */
  async confirm(
    userId: number,
    id: number,
    reqId: number,
  ): Promise<WrongQuestionView> {
    /** 当前题目 */
    const entity = await this.rowOf(userId, id);
    if (!entity.complete) {
      // 注：设计 §4 的硬规则。库里本该没有 complete=false 的行（提交时就被跳过），
      // 这里是兜底 —— 一旦出现（例如手工改库），不能让残缺题干进入复习
      throw new ConflictException('题干不完整，请重拍后再确认');
    }
    /** 迁移计划 */
    const plan = planTransition(entity.status, 'confirm');
    if (plan.conflict) {
      throw new ConflictException(plan.conflict);
    }
    if (plan.next === null) {
      return this.querySrv.show(userId, id);
    }
    /** 操作时间 */
    const at = Date.now();
    /** 操作序号 */
    const operateId = await this.operateSrv.create(
      'wrong_question',
      'confirm',
      userId,
    );
    /** 写库结果 */
    const result = await this.questionRepository.update(
      { id, status: In(sourceStatusesOf('confirm')) },
      {
        status: plan.next,
        // 注：确认后**次日**才进复习队列（产品决策）—— 刚录完就让孩子重做体验很差。
        // 少了这一句，新确认的题 `next_review_at` 仍是 0，会被复习队列当成“立即到期”
        nextReviewAt: startOfNextDay(at),
        update: {
          userId,
          operate: 'confirm',
          operateId,
          reqId,
          at,
        },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.querySrv.show(userId, id);
  }

  /**
   * 丢弃（不删行，保留可追溯）
   *
   * 注：`draft` / `confirmed` / `reviewing` 都可丢弃 —— 已掌握的不行（先撤销掌握）。
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 丢弃原因
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出
   * @throws ConflictException 题目已掌握或并发冲突时抛出
   */
  async discard(
    userId: number,
    id: number,
    values: WrongQuestionDiscardDto,
    reqId: number,
  ): Promise<WrongQuestionView> {
    /** 当前题目 */
    const entity = await this.rowOf(userId, id);
    /** 迁移计划 */
    const plan = planTransition(entity.status, 'discard');
    if (plan.conflict) {
      throw new ConflictException(plan.conflict);
    }
    if (plan.next === null) {
      return this.querySrv.show(userId, id);
    }
    /** 操作序号，注：丢弃原因就存在这条操作记录的备注里 */
    const operateId = await this.operateSrv.create(
      'wrong_question',
      'discard',
      userId,
      values.reason,
    );
    /** 写库结果 */
    const result = await this.questionRepository.update(
      { id, status: In(sourceStatusesOf('discard')) },
      {
        status: plan.next,
        update: {
          userId,
          operate: 'discard',
          operateId,
          reqId,
          at: Date.now(),
        },
      },
    );
    if (!result.affected) {
      throw new ConflictException('题目状态已变化，请刷新后重试');
    }
    return this.querySrv.show(userId, id);
  }

  /**
   * 取当前可见的一道题
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @returns 题目实体
   * @throws NotFoundException 题目不存在或不在可见范围内时抛出（两种情形同一个文案）
   */
  private async rowOf(
    userId: number,
    id: number,
  ): Promise<WrongQuestionEntity> {
    /** 可见范围 */
    const scope = await this.studentSrv.scopeOf(userId);
    /** 题目 */
    const entity = await this.questionRepository.findOne({ where: { id } });
    if (!entity || !canAccessStudent(scope, entity.studentId)) {
      throw new NotFoundException('错题不存在');
    }
    return entity;
  }
}
