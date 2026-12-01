// 外部依赖
import { NotFoundException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { StudentScope } from '../student/student.scope.js';
import type { StudentService } from '../student/student.service.js';
import type { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import type { ReviewQueueQueryDto } from './review.query.dto.js';
import { ReviewService } from './review.service.js';

/**
 * 造一道题
 *
 * @param partial 覆盖字段
 * @returns 题目实体
 */
function rowOf(
  partial: Partial<WrongQuestionEntity> = {},
): WrongQuestionEntity {
  return {
    id: 21,
    studentId: 1,
    imageId: 5,
    seq: 2,
    type: 'choice',
    stem: '下列分数中最大的是',
    stemLatex: '',
    options: null,
    answer: 'B',
    studentAnswer: 'A',
    answerStruck: false,
    complete: true,
    verdict: 'wrong',
    nodeIds: [],
    causeTags: [],
    difficulty: 3,
    confidence: 0.9,
    status: 'reviewing',
    mastery: 47,
    masterySource: 'auto',
    reviewCount: 3,
    lastReviewAt: 1_700_000_000_000,
    nextReviewAt: 1_700_000_000_000,
    intervalDays: 14,
    easeFactor: 2.5,
    lapses: 0,
    create: { userId: 1, at: 1 },
    update: { userId: 1, operate: 'review', operateId: 0, reqId: 0, at: 1 },
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 可见范围、返回行与计数
 * @returns 被测服务与两个替身
 */
function serviceOf(
  options: {
    scope?: StudentScope;
    rows?: WrongQuestionEntity[];
    total?: number;
    counts?: number[];
  } = {},
) {
  /** 计数替身，按调用顺序返回 */
  const counts = [...(options.counts ?? [0, 0, 0, 0])];
  /** 错题存储器替身 */
  const repo = {
    findAndCount: vi.fn(async () => [options.rows ?? [], options.total ?? 0]),
    count: vi.fn(async () => counts.shift() ?? 0),
  };
  /** 学生服务替身 */
  const studentSrv = {
    scopeOf: vi.fn(async () => options.scope ?? { all: true, studentIds: [] }),
  };
  return {
    service: new ReviewService(
      repo as never,
      studentSrv as unknown as StudentService,
    ),
    repo,
    studentSrv,
  };
}

describe('复习队列', () => {
  it('管理员不传学生时取全部，默认 20 条', async () => {
    const { service, repo } = serviceOf({ rows: [rowOf()], total: 1 });

    const result = await service.queue(1, {});

    const [args] = repo.findAndCount.mock.calls[0] as [
      { where: Record<string, unknown>; take: number },
    ];
    expect(args.where['studentId']).toBeUndefined();
    expect(args.take).toBe(20);
    expect(result.total).toBe(1);
    expect(result.data[0].id).toBe(21);
  });

  it('只取 confirmed / reviewing，且题干必须完整', async () => {
    const { service, repo } = serviceOf();

    await service.queue(1, {});

    const [args] = repo.findAndCount.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    const status = args.where['status'] as FindOperator<string[]>;
    expect(status.value).toEqual(['confirmed', 'reviewing']);
    expect(args.where['complete']).toBe(true);
  });

  it('到期条件包含 0（历史待复习题不能永远不出队）', async () => {
    const { service, repo } = serviceOf();

    await service.queue(1, {});

    const [args] = repo.findAndCount.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    const due = args.where['nextReviewAt'] as FindOperator<number>;
    expect(due).toBeInstanceOf(FindOperator);
    // Raw 的 SQL 片段里必须同时有 = 0 与 <= now
    expect(due.getSql?.('next_review_at')).toBe(
      '(next_review_at = 0 OR next_review_at <= :now)',
    );
  });

  it('家长按名下学生过滤', async () => {
    const { service, repo } = serviceOf({
      scope: { all: false, studentIds: [2, 3] },
    });

    await service.queue(9, {});

    const [args] = repo.findAndCount.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    const filter = args.where['studentId'] as FindOperator<number[]>;
    expect(filter.value).toEqual([2, 3]);
  });

  it('可见范围为空时直接返回空队列，不查库', async () => {
    const { service, repo } = serviceOf({
      scope: { all: false, studentIds: [] },
    });

    const result = await service.queue(9, {});

    expect(result).toEqual({ total: 0, data: [] });
    expect(repo.findAndCount).not.toHaveBeenCalled();
  });

  it('显式指定不可见的学生 → 404，而不是空队列', async () => {
    const { service, repo } = serviceOf({
      scope: { all: false, studentIds: [2] },
    });

    await expect(
      service.queue(9, { studentId: 1 } satisfies ReviewQueueQueryDto),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findAndCount).not.toHaveBeenCalled();
  });

  it('取题上限夹到 50，非正数回落到默认值', async () => {
    const { service, repo } = serviceOf();

    await service.queue(1, { limit: 999 });
    await service.queue(1, { limit: 0 });

    const calls = repo.findAndCount.mock.calls as [{ take: number }][];
    expect(calls[0][0].take).toBe(50);
    expect(calls[1][0].take).toBe(20);
  });

  it('卡片带上「可标记掌握」提示', async () => {
    const { service } = serviceOf({ rows: [rowOf()] });

    const result = await service.queue(1, {});

    expect(result.data[0].masteryHint).toBe(true);
    expect(result.data[0].intervalDays).toBe(14);
  });

  it('刚复习过、间隔不足的题不提示掌握', async () => {
    const { service } = serviceOf({
      rows: [rowOf({ intervalDays: 3, reviewCount: 2 })],
    });

    const result = await service.queue(1, {});

    expect(result.data[0].masteryHint).toBe(false);
  });
});

describe('复习概览', () => {
  it('按可见范围返回四类计数', async () => {
    const { service, repo } = serviceOf({ counts: [5, 3, 2, 11] });

    const result = await service.summary(1);

    expect(result).toEqual({ due: 5, confirmed: 3, reviewing: 2, mastered: 11 });
    expect(repo.count).toHaveBeenCalledTimes(4);
  });

  it('可见范围为空时直接返回全 0，不查库', async () => {
    const { service, repo } = serviceOf({
      scope: { all: false, studentIds: [] },
    });

    const result = await service.summary(9);

    expect(result).toEqual({ due: 0, confirmed: 0, reviewing: 0, mastered: 0 });
    expect(repo.count).not.toHaveBeenCalled();
  });

  it('显式指定不可见的学生 → 404', async () => {
    const { service } = serviceOf({
      scope: { all: false, studentIds: [2] },
    });

    await expect(service.summary(9, 1)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
