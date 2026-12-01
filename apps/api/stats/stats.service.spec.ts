// 外部依赖
import { NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { StudentScope } from '../student/student.scope.js';
import type { StudentService } from '../student/student.service.js';
import type { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import { StatsService } from './stats.service.js';

/** 一天毫秒数 */
const DAY = 24 * 60 * 60 * 1000;
/** 测试时刻 */
const NOW = Date.UTC(2026, 10, 29, 1, 0, 0);

/**
 * 造一行错题
 *
 * @param partial 覆盖字段
 * @returns 错题实体
 */
function rowOf(
  partial: Partial<WrongQuestionEntity> = {},
): WrongQuestionEntity {
  return {
    id: 1,
    status: 'confirmed',
    reviewCount: 1,
    lastReviewAt: NOW - DAY,
    nextReviewAt: 0,
    nodeIds: [],
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 可见范围、错题、知识点
 * @returns 被测服务与替身
 */
function serviceOf(
  options: {
    scope?: StudentScope;
    rows?: WrongQuestionEntity[];
    points?: { id: string; name: string }[];
  } = {},
) {
  /** 错题存储器替身 */
  const questionRepository = {
    find: vi.fn(async (_arg: unknown) => options.rows ?? []),
  };
  /** 知识点存储器替身 */
  const knowledgeRepository = {
    find: vi.fn(async (_arg: unknown) => options.points ?? []),
  };
  /** 学生服务替身 */
  const studentSrv = {
    scopeOf: vi.fn(async () => options.scope ?? { all: true, studentIds: [] }),
  };
  return {
    service: new StatsService(
      questionRepository as never,
      knowledgeRepository as never,
      studentSrv as unknown as StudentService,
    ),
    questionRepository,
    knowledgeRepository,
  };
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('总览', () => {
  it('默认最近 7 天，按可见范围聚合', async () => {
    const { service } = serviceOf({
      rows: [
        rowOf({ id: 1 }),
        rowOf({ id: 2, status: 'mastered', reviewCount: 3 }),
      ],
    });

    const result = await service.overview(1, {});

    expect(result.days).toBe(7);
    expect(result.total).toBe(2);
    expect(result.mastered).toBe(1);
    expect(result.masteryRate).toBe(0.5);
    expect(result.totalReviews).toBe(4);
  });

  it('显式天数按传入值统计窗口', async () => {
    const { service } = serviceOf({
      rows: [rowOf({ lastReviewAt: NOW - 10 * DAY })],
    });

    const result = await service.overview(1, { days: 30 });

    expect(result.days).toBe(30);
    expect(result.recentReviewed).toBe(1);
  });

  it('可见范围为空时直接返回全 0，不查库', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [] },
    });

    const result = await service.overview(9, {});

    expect(result.total).toBe(0);
    expect(questionRepository.find).not.toHaveBeenCalled();
  });

  it('显式指定不可见的学生 → 404', async () => {
    const { service } = serviceOf({
      scope: { all: false, studentIds: [2] },
    });

    await expect(service.overview(9, { studentId: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('知识点分布', () => {
  it('补上知识点显示名', async () => {
    const { service, knowledgeRepository } = serviceOf({
      rows: [
        rowOf({ id: 1, nodeIds: ['A'] }),
        rowOf({ id: 2, nodeIds: ['A', 'B'] }),
      ],
      points: [
        { id: 'A', name: '一元一次方程' },
        { id: 'B', name: '分式' },
      ],
    });

    const result = await service.knowledge(1, {});

    expect(knowledgeRepository.find).toHaveBeenCalledTimes(1);
    expect(result.data[0]).toMatchObject({ id: 'A', name: '一元一次方程', total: 2 });
    expect(result.data[1]).toMatchObject({ id: 'B', name: '分式', total: 1 });
  });

  it('没有知识点时不查词表，全部记为未归类', async () => {
    const { service, knowledgeRepository } = serviceOf({
      rows: [rowOf({ nodeIds: [] })],
    });

    const result = await service.knowledge(1, {});

    expect(knowledgeRepository.find).not.toHaveBeenCalled();
    expect(result).toMatchObject({ total: 1, classified: 0, unclassified: 1 });
  });

  it('显式指定不可见的学生 → 404', async () => {
    const { service } = serviceOf({
      scope: { all: false, studentIds: [2] },
    });

    await expect(service.knowledge(9, { studentId: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
