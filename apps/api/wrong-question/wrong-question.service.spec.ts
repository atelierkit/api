// 外部依赖
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { CaptureImageEntity } from '../capture/capture-image.entity.js';
import type { ValidationFailedBody } from '../shared/common/validation.exception.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import type { QuestionBatchDto, QuestionItemDto } from './wrong-question.dto.js';
import { WrongQuestionService } from './wrong-question.service.js';

/**
 * 造一道题
 *
 * @param partial 覆盖字段
 * @returns 题目
 */
function itemOf(partial: Partial<QuestionItemDto> = {}): QuestionItemDto {
  return {
    seq: 1,
    type: 'fill',
    stem: '解方程 x²=1',
    complete: true,
    ...partial,
  };
}

/**
 * 造提交内容
 *
 * @param items 题目列表
 * @returns 提交内容
 */
function batchOf(...items: QuestionItemDto[]): QuestionBatchDto {
  return { items };
}

/**
 * 造一张采集图片
 *
 * @param partial 覆盖字段
 * @returns 采集图片
 */
function imageOf(
  partial: Partial<CaptureImageEntity> = {},
): CaptureImageEntity {
  return {
    id: 1,
    studentId: 1,
    dedupeKey: 'abc',
    path: 'capture/1/x.png',
    thumbPath: '',
    width: 0,
    height: 0,
    bytes: 12,
    mime: 'image/png',
    note: '',
    status: 'pending',
    source: 'workbuddy',
    create: { userId: 0, at: 1 },
    update: { userId: 0, operate: 'create', operateId: 0, reqId: 0, at: 1 },
    ...partial,
  } as CaptureImageEntity;
}

/**
 * 造一条既有题目
 *
 * @param partial 覆盖字段
 * @returns 题目实体
 */
function rowOf(partial: Partial<WrongQuestionEntity> = {}): WrongQuestionEntity {
  return {
    id: 21,
    studentId: 1,
    imageId: 1,
    seq: 1,
    type: 'fill',
    stem: '旧题干',
    status: 'draft',
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 图片与既有题目
 * @returns 被测服务与两个仓储替身
 */
function serviceOf(
  options: {
    image?: CaptureImageEntity | null;
    rows?: WrongQuestionEntity[];
    insertIds?: number[];
  } = {},
) {
  /** 自增的插入ID */
  const insertIds = [...(options.insertIds ?? [31, 32, 33])];
  /** 错题仓储替身 */
  const questionRepository = {
    find: vi.fn(async (_arg: unknown) => options.rows ?? []),
    findOne: vi.fn(async (_arg: unknown): Promise<WrongQuestionEntity | null> => null),
    insert: vi.fn(async (_arg: unknown) => ({
      identifiers: [{ id: insertIds.shift() ?? 99 }],
    })),
    update: vi.fn(async (_arg: unknown, _value: unknown) => ({ affected: 1 })),
  };
  /** 采集图片仓储替身 */
  const captureRepository = {
    findOne: vi.fn(async (_arg: unknown) =>
      options.image === undefined ? imageOf() : options.image,
    ),
    update: vi.fn(async (_arg: unknown, _value: unknown) => ({ affected: 1 })),
  };
  return {
    service: new WrongQuestionService(
      questionRepository as never,
      captureRepository as never,
    ),
    questionRepository,
    captureRepository,
  };
}

describe('归属与身份校验', () => {
  it('守卫没挂上身份（studentId 为 0）→ 403，且不查库', async () => {
    const { service, captureRepository, questionRepository } = serviceOf();

    await expect(
      service.upsertBatch(1, 0, batchOf(itemOf()), 88),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });

  it('图片不存在 → 404（不是 403）', async () => {
    const { service, questionRepository } = serviceOf({ image: null });

    await expect(
      service.upsertBatch(9, 1, batchOf(itemOf()), 88),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });

  it('图片属于别的学生 → 同样 404，不泄露「这张图存在」', async () => {
    const { service, questionRepository } = serviceOf({
      image: imageOf({ id: 2, studentId: 2 }),
    });

    const error = await service
      .upsertBatch(2, 1, batchOf(itemOf()), 88)
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).message).toBe('图片不存在');
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });

  it('批内题号重复 → 400 逐字段原因，且不查库不写库', async () => {
    const { service, captureRepository, questionRepository } = serviceOf();

    const error = await service
      .upsertBatch(
        1,
        1,
        batchOf(itemOf({ seq: 1 }), itemOf({ seq: 1 })),
        88,
      )
      .catch((err: unknown) => err);

    expect((error as { getStatus(): number }).getStatus()).toBe(400);
    expect(
      ((error as { getResponse(): ValidationFailedBody }).getResponse()).fields,
    ).toEqual([{ field: 'items.1.seq', reason: '题号 1 与第 1 项重复' }]);
    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });
});

describe('首次提交', () => {
  it('逐题插入，返回与入参同序的 [{ id, seq, status }]，并把图片推进到 parsed', async () => {
    const { service, questionRepository, captureRepository } = serviceOf({
      insertIds: [31, 32],
    });

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(itemOf({ seq: 1 }), itemOf({ seq: 2 })),
      88,
    );

    expect(result).toEqual([
      { id: 31, seq: 1, status: 'draft' },
      { id: 32, seq: 2, status: 'draft' },
    ]);
    // 注：题目继承图片的 studentId，而不是请求体带来的
    expect(questionRepository.insert.mock.calls.map((call) => call[0])).toEqual([
      expect.objectContaining({ studentId: 1, imageId: 1, seq: 1 }),
      expect.objectContaining({ studentId: 1, imageId: 1, seq: 2 }),
    ]);
    expect(captureRepository.update).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({ status: 'parsed' }),
    );
  });

  it('图片已是 parsed 时不再重复写状态', async () => {
    const { service, captureRepository } = serviceOf({
      image: imageOf({ status: 'parsed' }),
    });

    await service.upsertBatch(1, 1, batchOf(itemOf()), 88);

    expect(captureRepository.update).not.toHaveBeenCalled();
  });

  it('图片已 discarded 时不复活成 parsed（终态不改）', async () => {
    const { service, captureRepository } = serviceOf({
      image: imageOf({ status: 'discarded' }),
    });

    await service.upsertBatch(1, 1, batchOf(itemOf()), 88);

    expect(captureRepository.update).not.toHaveBeenCalled();
  });
});

describe('重复提交（按 (image_id, seq) 覆盖）', () => {
  it('已有同题号的行 → 走 update，返回既有 id 与**既有进度**', async () => {
    const { service, questionRepository, captureRepository } = serviceOf({
      rows: [rowOf({ id: 21, seq: 1, status: 'confirmed' })],
    });

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(itemOf({ seq: 1, stem: '新题干' })),
      88,
    );

    expect(result).toEqual([{ id: 21, seq: 1, status: 'confirmed' }]);
    expect(questionRepository.insert).not.toHaveBeenCalled();
    expect(questionRepository.update).toHaveBeenCalledWith(
      { id: 21 },
      expect.objectContaining({ stem: '新题干' }),
    );
    // 注：覆盖不能把学习进度写回 draft
    expect(
      (questionRepository.update.mock.calls[0][1] as Record<string, unknown>)[
        'status'
      ],
    ).toBeUndefined();
    // 题目已入库，图片状态仍要推进（首次提交失败后重试的常见路径）
    expect(captureRepository.update).toHaveBeenCalled();
  });

  it('并发提交撞唯一索引（23505）→ 改为覆盖先插进去的那一行，而不是 500', async () => {
    const { service, questionRepository } = serviceOf();
    questionRepository.insert.mockRejectedValue({ code: '23505' });
    questionRepository.findOne.mockResolvedValue(rowOf({ id: 21, seq: 1 }));

    const result = await service.upsertBatch(1, 1, batchOf(itemOf()), 88);

    expect(result).toEqual([{ id: 21, seq: 1, status: 'draft' }]);
    /** 覆盖时写入的列 */
    const values = questionRepository.update.mock.calls[0][1] as {
      update: { operate: string };
    };
    expect(values.update.operate).toBe('update');
  });

  it('23505 但回查不到那一行（八成是别的唯一约束）→ 照常上抛', async () => {
    const { service, questionRepository } = serviceOf();
    questionRepository.insert.mockRejectedValue({ code: '23505' });

    await expect(
      service.upsertBatch(1, 1, batchOf(itemOf()), 88),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('非唯一约束的写入失败照常上抛（不能误报成「已入库」）', async () => {
    const { service, questionRepository, captureRepository } = serviceOf();
    questionRepository.insert.mockRejectedValue(new Error('连接中断'));

    await expect(
      service.upsertBatch(1, 1, batchOf(itemOf()), 88),
    ).rejects.toThrow('连接中断');
    expect(captureRepository.update).not.toHaveBeenCalled();
  });
});

describe('题干不完整（待重拍）', () => {
  it('complete:false 的题不入库，在响应里标成 incomplete 且 id 为 0', async () => {
    const { service, questionRepository } = serviceOf({ insertIds: [31] });

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(itemOf({ seq: 1 }), itemOf({ seq: 2, complete: false })),
      88,
    );

    expect(result).toEqual([
      { id: 31, seq: 1, status: 'draft' },
      { id: 0, seq: 2, status: 'incomplete' },
    ]);
    expect(questionRepository.insert).toHaveBeenCalledTimes(1);
    expect(questionRepository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ seq: 1 }),
    );
  });

  it('整页都要重拍时既不写库，也不推进图片状态（图片还没处理完）', async () => {
    const { service, questionRepository, captureRepository } = serviceOf();

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(itemOf({ seq: 1, complete: false })),
      88,
    );

    expect(result).toEqual([{ id: 0, seq: 1, status: 'incomplete' }]);
    expect(questionRepository.find).not.toHaveBeenCalled();
    expect(questionRepository.insert).not.toHaveBeenCalled();
    expect(captureRepository.update).not.toHaveBeenCalled();
  });
});

describe('自动确认', () => {
  it('高置信度的明确错题 → confirmed，复习时间排到次日 0 点，operate 记 auto-confirm', async () => {
    // 注 1：时间点用 `Date.UTC` 显式给，不能用 `new Date(2026, 11, 2, 19)` ——
    // 后者按**运行环境的本地时区**解释，本机 GMT+8 下恰好对，CI 的 UTC 下会差 8 小时，
    // 断言必然失败（2026-12-02 实测踩中）。
    // 注 2：`startOfNextDay` 固定按 +08:00 计算，所以"北京时间 12-03 00:00"= UTC 12-02 16:00。
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 2, 11, 0, 0));
    try {
      const { service, questionRepository } = serviceOf();
      /** 入库列 */
      const columns = () =>
        questionRepository.insert.mock.calls[0][0] as unknown as {
          status: string;
          nextReviewAt?: number;
          update: { operate: string };
        };

      const result = await service.upsertBatch(
        1,
        1,
        batchOf(itemOf({ seq: 1, verdict: 'wrong', confidence: 0.9 })),
        88,
      );

      expect(result).toEqual([{ id: 31, seq: 1, status: 'confirmed' }]);
      expect(columns().status).toBe('confirmed');
      expect(columns().nextReviewAt).toBe(Date.UTC(2026, 11, 2, 16, 0, 0));
      // 注：能分清"人确认的"与"机器放的"
      expect(columns().update.operate).toBe('auto-confirm');
    } finally {
      vi.useRealTimers();
    }
  });

  it('置信度不足或判定不明 → 仍是 draft，且不写复习时间', async () => {
    const { service, questionRepository } = serviceOf();

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(
        itemOf({ seq: 1, verdict: 'wrong', confidence: 0.6 }),
        itemOf({ seq: 2, verdict: 'unknown', confidence: 0.99 }),
      ),
      88,
    );

    expect(result.map((item) => item.status)).toEqual(['draft', 'draft']);
    const first = questionRepository.insert.mock.calls[0][0] as unknown as {
      nextReviewAt?: number;
    };
    // 注：不写这一列，让实体默认值 0（待复习）生效
    expect(first.nextReviewAt).toBeUndefined();
  });

  it('autoConfirm: false 时全部落 draft（供"先看看再入库"）', async () => {
    const { service } = serviceOf();

    const result = await service.upsertBatch(
      1,
      1,
      {
        items: [itemOf({ verdict: 'wrong', confidence: 0.99 })],
        autoConfirm: false,
      },
      88,
    );

    expect(result[0].status).toBe('draft');
  });

  it('重复提交覆盖既有题时不改状态 —— 已掌握的题不会被打回复习', async () => {
    const { service, questionRepository } = serviceOf({
      rows: [rowOf({ id: 21, seq: 1, status: 'mastered' })],
    });

    const result = await service.upsertBatch(
      1,
      1,
      batchOf(itemOf({ seq: 1, verdict: 'wrong', confidence: 0.99 })),
      88,
    );

    expect(result).toEqual([{ id: 21, seq: 1, status: 'mastered' }]);
    expect(questionRepository.update).toHaveBeenCalledWith(
      { id: 21 },
      expect.not.objectContaining({ status: 'confirmed' }),
    );
  });
});

describe('纯文字录入（无图片）', () => {
  it('不查图片、imageId 落 null，题目归属仍来自 Key', async () => {
    const { service, questionRepository, captureRepository } = serviceOf();

    const result = await service.createTextBatch(
      1,
      batchOf(itemOf({ seq: 0, stem: '老师在课上讲的题' })),
      88,
    );

    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(questionRepository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ studentId: 1, imageId: null, seq: 0 }),
    );
    expect(result).toEqual([{ id: 31, seq: 0, status: 'draft' }]);
  });

  it('与图片链路同一套自动确认规则', async () => {
    const { service } = serviceOf();

    const result = await service.createTextBatch(
      1,
      batchOf(itemOf({ seq: 1, verdict: 'wrong', confidence: 0.8 })),
      88,
    );

    expect(result[0].status).toBe('confirmed');
  });

  it('身份缺失 → 403，且不写库', async () => {
    const { service, questionRepository } = serviceOf();

    await expect(
      service.createTextBatch(0, batchOf(itemOf()), 88),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });

  it('批内题号重复仍按 400 拒绝（没有唯一索引兜底，更要在服务层拦）', async () => {
    const { service, questionRepository } = serviceOf();

    const error = await service
      .createTextBatch(1, batchOf(itemOf({ seq: 1 }), itemOf({ seq: 1 })), 88)
      .catch((err: unknown) => err);

    expect((error as { getStatus(): number }).getStatus()).toBe(400);
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });

  it('残缺题返回 incomplete，与非文字链路形状一致', async () => {
    const { service, questionRepository } = serviceOf();

    const result = await service.createTextBatch(
      1,
      batchOf(itemOf({ seq: 1, complete: false })),
      88,
    );

    expect(result).toEqual([{ id: 0, seq: 1, status: 'incomplete' }]);
    expect(questionRepository.insert).not.toHaveBeenCalled();
  });
});
