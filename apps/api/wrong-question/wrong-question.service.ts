// 外部依赖
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
// 内部依赖
import { ValidationFailedException } from '../shared/common/validation.exception.js';
import {
  CAPTURE_PARSED,
  CAPTURE_PENDING,
} from '../capture/capture.constant.js';
import { CaptureImageEntity } from '../capture/capture-image.entity.js';
import { startOfNextDay } from '../review/review.schedule.js';
import { QuestionBatchDto, QuestionItemDto } from './wrong-question.dto.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import {
  QUESTION_CONFIRMED,
  QUESTION_INCOMPLETE,
} from './wrong-question.constant.js';
import {
  type QuestionRef,
  type QuestionWriteContext,
  duplicateSeqFieldsOf,
  isUniqueViolation,
  questionInsertOf,
  questionUpdateOf,
  shouldAutoConfirm,
  splitByComplete,
} from './wrong-question.util.js';

/**
 * 错题服务
 *
 * 本步只做「批量切题入库」（设计 §5 的 `POST /capture/:imageId/questions`）。
 * 列表 / 确认 / 丢弃在 M3。
 *
 * 四条纪律：
 * 1. **身份只来自 API Key** —— 题目继承图片的 `studentId`，请求体里没有这个参数可传；
 * 2. **越权一律 404** —— 图片不属于本 Key 的学生时回 404 而不是 403，
 *    403 等于确认「这张图存在」；
 * 3. **按 `(image_id, seq)` 覆盖** —— 同一张图重复提交不会造出 6 份题；
 * 4. **不改学习进度** —— 覆盖只写内容列，`status` / 掌握度留在原值（见 `QuestionUpdate`）。
 *
 * ⚠️ 覆盖是「整行内容替换」而不是「只改传了的字段」：agent 每次提交的是一道题的
 * **完整识别结果**，不是增量补丁。按补丁处理会让上一次识别留下的 `studentAnswer` /
 * `answerStruck` 默默挂在本次结果上 —— 那两个字段恰恰是"学生写了什么"的事实来源，
 * 残留比缺失更危险。
 */
@Injectable()
export class WrongQuestionService {
  /**
   * 构造函数
   *
   * @param questionRepository 错题存储器
   * @param captureRepository 采集图片存储器，注：只为校验归属与推进图片状态
   */
  constructor(
    @InjectRepository(WrongQuestionEntity)
    private readonly questionRepository: Repository<WrongQuestionEntity>,
    @InjectRepository(CaptureImageEntity)
    private readonly captureRepository: Repository<CaptureImageEntity>,
  ) {}

  /**
   * 批量提交一张图的切题结果
   *
   * 注：逐题写入而不是一条多值 INSERT + `ON CONFLICT`：后者在 PostgreSQL 里
   * 不保证 `RETURNING` 与入参同序，拿不到位次对应关系就拼不出 `[{ id, seq, status }]`。
   * 一页最多几十题，逐条写的代价可以忽略。
   *
   * 也没有包事务：中途失败时已写的几行会留下，但重复提交会按 `(image_id, seq)` 覆盖，
   * 重试即收敛 —— 设计 §9 的「任何一步失败都不能让图片丢失」靠的是这个幂等性，
   * 而不是回滚（回滚反而会让"传了一半"变成"全丢"）。
   *
   * @param imageId 图片ID
   * @param studentId Key 绑定的学生ID，注：身份来源，不接受请求体覆盖
   * @param values 提交内容
   * @param reqId 请求日志ID
   * @returns 逐题结果，与 `values.items` 同序
   * @throws ForbiddenException 守卫没挂上学生身份时抛出
   * @throws ValidationFailedException 批内题号重复时抛出
   * @throws NotFoundException 图片不存在或不属于本 Key 的学生时抛出
   */
  async upsertBatch(
    imageId: number,
    studentId: number,
    values: QuestionBatchDto,
    reqId: number = 0,
  ): Promise<QuestionRef[]> {
    if (!studentId) {
      // 守卫没挂上身份时宁可拒绝，也不能把题目记到「学生 0」名下
      throw new ForbiddenException('缺少学生身份');
    }
    /** 批内重复题号 */
    const duplicated = duplicateSeqFieldsOf(values.items);
    if (duplicated.length) {
      throw new ValidationFailedException(duplicated);
    }
    /** 来源图片 */
    const image = await this.captureRepository.findOne({
      where: { id: imageId },
    });
    if (!image || image.studentId !== studentId) {
      // 注：越权与不存在回同一个 404，不泄露「这个 ID 存在」
      throw new NotFoundException('图片不存在');
    }
    /** 可入库的与待重拍的 */
    const { accepted } = splitByComplete(values.items);
    /** 该图已有的行，按题号索引 */
    const existsBySeq = await this.rowsBySeq(imageId, accepted);
    /** 写入上下文 */
    const context: QuestionWriteContext = {
      imageId,
      studentId,
      reqId,
      at: Date.now(),
    };
    /** 是否按置信度自动确认，注：默认开 */
    const autoConfirm = values.autoConfirm ?? true;
    /** 逐题结果，按题号索引 */
    const refsBySeq = new Map<number, QuestionRef>();
    for (const item of accepted) {
      /** 同题号的既有行 */
      const exists = existsBySeq.get(item.seq);
      refsBySeq.set(
        item.seq,
        exists
          ? await this.overwrite(exists, item, context)
          : await this.createOne(item, context, autoConfirm),
      );
    }
    if (refsBySeq.size) {
      // 注：一道题都没入库（整页都要重拍）时不推进图片状态 —— 图片还没处理完
      await this.markParsed(image, context);
    }
    return values.items.map(
      (item) =>
        refsBySeq.get(item.seq) ?? {
          // 题干不完整：不入库，只在响应里标出来，进「待重拍」
          id: 0,
          seq: item.seq,
          status: QUESTION_INCOMPLETE,
        },
    );
  }

  /**
   * 纯文字录入（无图片）
   *
   * 用于"老师在课上讲的题""学生口述的题"这类没有照片的输入，以及家长补录。
   * 与图片链路共用同一套字段校验、自动确认规则与响应形状，区别只有两点：
   * 1. `image_id` 落 `null`，不校验归属图片、也不推进图片状态；
   * 2. **没有内容哈希可去重** —— 每次调用都会新增行。重复提交是"多了一条待丢弃的记录"，
   *    而不是静默覆盖：没有图片字节就没有稳定的幂等键，与其编一个（如题干哈希，
   *    改一个字就失效）不如让重复可见、由人丢弃。
   *
   * @param studentId Key 绑定的学生ID，注：身份来源，不接受请求体覆盖
   * @param values 提交内容
   * @param reqId 请求日志ID
   * @returns 逐题结果，与 `values.items` 同序
   * @throws ForbiddenException 守卫没挂上学生身份时抛出
   * @throws ValidationFailedException 批内题号重复时抛出
   */
  async createTextBatch(
    studentId: number,
    values: QuestionBatchDto,
    reqId: number = 0,
  ): Promise<QuestionRef[]> {
    if (!studentId) {
      throw new ForbiddenException('缺少学生身份');
    }
    /** 批内重复题号 */
    const duplicated = duplicateSeqFieldsOf(values.items);
    if (duplicated.length) {
      throw new ValidationFailedException(duplicated);
    }
    /** 可入库的与待重拍的 */
    const { accepted } = splitByComplete(values.items);
    /** 写入上下文，注：没有来源图片 */
    const context: QuestionWriteContext = {
      imageId: null,
      studentId,
      reqId,
      at: Date.now(),
    };
    /** 是否按置信度自动确认，注：默认开 */
    const autoConfirm = values.autoConfirm ?? true;
    /** 逐题结果，按题号索引 */
    const refsBySeq = new Map<number, QuestionRef>();
    for (const item of accepted) {
      refsBySeq.set(item.seq, await this.createOne(item, context, autoConfirm));
    }
    return values.items.map(
      (item) =>
        refsBySeq.get(item.seq) ?? {
          // 题干不完整：不入库，只在响应里标出来，进「待重拍」
          id: 0,
          seq: item.seq,
          status: QUESTION_INCOMPLETE,
        },
    );
  }

  /**
   * 取该图已有的行
   *
   * @param imageId 图片ID
   * @param items 本次要入库的题目
   * @returns 题号到既有行的映射
   */
  private async rowsBySeq(
    imageId: number,
    items: readonly QuestionItemDto[],
  ): Promise<Map<number, WrongQuestionEntity>> {
    /** 题号到既有行的映射 */
    const bySeq = new Map<number, WrongQuestionEntity>();
    if (!items.length) {
      // 整页都要重拍时不必查库
      return bySeq;
    }
    const rows = await this.questionRepository.find({ where: { imageId } });
    for (const row of rows) {
      bySeq.set(row.seq, row);
    }
    return bySeq;
  }

  /**
   * 覆盖既有行
   *
   * @param exists 既有行
   * @param item 提交的一道题
   * @param context 身份与审计信息
   * @returns 逐题结果，注：`status` 取覆盖前的值（学习进度不因重新识别而回退）
   */
  private async overwrite(
    exists: WrongQuestionEntity,
    item: QuestionItemDto,
    context: QuestionWriteContext,
  ): Promise<QuestionRef> {
    await this.questionRepository.update(
      { id: exists.id },
      questionUpdateOf(item, context),
    );
    return { id: exists.id, seq: item.seq, status: exists.status };
  }

  /**
   * 插入新行
   *
   * @param item 提交的一道题
   * @param context 身份与审计信息
   * @param autoConfirm 是否按置信度自动确认，注：只影响新建行
   * @returns 逐题结果
   */
  private async createOne(
    item: QuestionItemDto,
    context: QuestionWriteContext,
    autoConfirm: boolean,
  ): Promise<QuestionRef> {
    /** 写入列 */
    const columns = questionInsertOf(item, context);
    if (autoConfirm && shouldAutoConfirm(item)) {
      // 注：确认后次日才进复习队列，与人工确认同一产品决策（见 state.service 的同名逻辑）。
      // `operate` 记 auto-confirm 而不是 confirm —— 事后要能分清"人确认的"与"机器放的"。
      columns.status = QUESTION_CONFIRMED;
      columns.nextReviewAt = startOfNextDay(context.at);
      columns.update.operate = 'auto-confirm';
    }
    try {
      const result = await this.questionRepository.insert(columns);
      return {
        id: Number(result.identifiers[0].id),
        seq: item.seq,
        status: columns.status,
      };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      // 并发提交同一张图：另一个请求先插进了同一题，改为覆盖它（结果与串行提交一致）
      const again = await this.questionRepository.findOne({
        where: {
          // 注：纯文字录入没有图片，`image_id` 是 NULL —— TypeORM 的 where 不接受
          // 裸 `null`，必须用 `IsNull()`，否则编译期就报类型不匹配
          imageId: context.imageId === null ? IsNull() : context.imageId,
          seq: item.seq,
        },
      });
      if (!again) {
        throw error;
      }
      await this.questionRepository.update(
        { id: again.id },
        questionUpdateOf(item, context),
      );
      return { id: again.id, seq: item.seq, status: again.status };
    }
  }

  /**
   * 推进图片状态：`pending → parsed`
   *
   * 注：只从 `pending` 推进 —— `archived` / `discarded` 是终态，迟到的提交
   * 不该把一张已清理或已放弃的图「复活」成 `parsed`
   *
   * @param image 来源图片
   * @param context 身份与审计信息
   */
  private async markParsed(
    image: CaptureImageEntity,
    context: QuestionWriteContext,
  ): Promise<void> {
    if (image.status !== CAPTURE_PENDING) {
      return;
    }
    await this.captureRepository.update(
      { id: image.id },
      {
        status: CAPTURE_PARSED,
        update: {
          userId: 0,
          operate: 'parse',
          operateId: 0,
          reqId: context.reqId,
          at: context.at,
        },
      },
    );
  }
}
