// 外部依赖
import { NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { StudentScope } from '../student/student.scope.js';
import type { StudentService } from '../student/student.service.js';
import type { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import type { OperateService } from '@shared';
import type { ReviewResultDto } from './review.dto.js';
import { ReviewResultService } from './review.result.service.js';

/** 测试时刻：2026-11-28 10:00 +08:00 */
const NOW = Date.UTC(2026, 10, 28, 2, 0, 0);
/** 当地当天 0 点 */
const TODAY = Date.UTC(2026, 10, 27, 16, 0, 0);
/** 一天毫秒数 */
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  // 注：服务内部取 Date.now()，不固定时钟就无法断言到期时间
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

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
    status: 'confirmed',
    mastery: 0,
    masterySource: '',
    reviewCount: 0,
    lastReviewAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    create: { userId: 1, at: 1 },
    update: { userId: 1, operate: 'create', operateId: 0, reqId: 0, at: 1 },
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 题目、写库影响行数、可见范围
 * @returns 被测服务与三个替身
 */
function serviceOf(
  options: {
    row?: WrongQuestionEntity | null;
    affected?: number;
    scope?: StudentScope;
  } = {},
) {
  /** 题目，注：`findOne` 会被调用两次（取原行 + 写后重读），两次都返回同一行 */
  const row = options.row === undefined ? rowOf() : options.row;
  /** 错题存储器替身 */
  const repo = {
    findOne: vi.fn(async () => row),
    update: vi.fn(async () => ({ affected: options.affected ?? 1 })),
  };
  /** 学生服务替身 */
  const studentSrv = {
    scopeOf: vi.fn(async () => options.scope ?? { all: true, studentIds: [] }),
  };
  /** 操作日志替身 */
  const operateSrv = {
    create: vi.fn(async () => 77),
  };
  return {
    service: new ReviewResultService(
      repo as never,
      studentSrv as unknown as StudentService,
      operateSrv as unknown as OperateService,
    ),
    repo,
    studentSrv,
    operateSrv,
  };
}

/**
 * 取写库时的条件与内容
 *
 * @param repo 存储器替身
 * @returns 第一次 update 的条件与内容
 */
function updateArgsOf(repo: { update: { mock: { calls: unknown[][] } } }) {
  return repo.update.mock.calls[0] as [
    Record<string, unknown>,
    Record<string, unknown>,
  ];
}

describe('提交复习结果', () => {
  it('首次记住：状态进 reviewing、间隔 1 天、复习次数 +1', async () => {
    const { service, repo } = serviceOf();
    /** 提交内容 */
    const values: ReviewResultDto = { grade: 'good', reviewCount: 0 };

    const card = await service.review(7, 21, values, 88);

    const [, patch] = updateArgsOf(repo);
    expect(patch['status']).toBe('reviewing');
    expect(patch['intervalDays']).toBe(1);
    expect(patch['reviewCount']).toBe(1);
    expect(patch['masterySource']).toBe('auto');
    expect(patch['nextReviewAt']).toBe(TODAY + DAY);
    expect(patch['update']).toMatchObject({
      userId: 7,
      operate: 'review',
      operateId: 0,
      reqId: 88,
    });
    expect(card.id).toBe(21);
  });

  it('条件里带来源状态与复习次数（并发守卫）', async () => {
    const { service, repo } = serviceOf({
      row: rowOf({ status: 'reviewing', reviewCount: 2, intervalDays: 3 }),
    });

    await service.review(7, 21, { grade: 'good', reviewCount: 2 }, 88);

    const [where] = updateArgsOf(repo);
    expect(where['id']).toBe(21);
    expect(where['reviewCount']).toBe(2);
    expect(where['status']).toBeDefined();
  });

  it('复习次数与库里不一致 → 409，不写库', async () => {
    const { service, repo } = serviceOf({
      row: rowOf({ status: 'reviewing', reviewCount: 3 }),
    });

    await expect(
      service.review(7, 21, { grade: 'good', reviewCount: 2 }, 88),
    ).rejects.toThrow('题目状态已变化，请刷新后重试');
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('并发冲突（affected=0）→ 409', async () => {
    const { service } = serviceOf({ affected: 0 });

    await expect(
      service.review(7, 21, { grade: 'good', reviewCount: 0 }, 88),
    ).rejects.toThrow('题目状态已变化，请刷新后重试');
  });

  it.each([
    ['mastered', '题目已掌握，如需继续复习请先撤销掌握'],
    ['discarded', '题目已丢弃，无法复习'],
    ['draft', '题目尚未确认，不能复习'],
  ])('%s 状态不能复习', async (status, message) => {
    const { service, repo } = serviceOf({
      row: rowOf({ status: status as WrongQuestionEntity['status'] }),
    });

    await expect(
      service.review(7, 21, { grade: 'good', reviewCount: 0 }, 88),
    ).rejects.toThrow(message);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('题干不完整的题不能复习', async () => {
    const { service } = serviceOf({ row: rowOf({ complete: false }) });

    await expect(
      service.review(7, 21, { grade: 'good', reviewCount: 0 }, 88),
    ).rejects.toThrow('题干不完整，请重拍后再复习');
  });

  it('题目不可见 → 404，不泄露它是否存在', async () => {
    const { service } = serviceOf({
      row: rowOf({ studentId: 2 }),
      scope: { all: false, studentIds: [1] },
    });

    await expect(
      service.review(7, 21, { grade: 'good', reviewCount: 0 }, 88),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('标记掌握', () => {
  it('来源按角色推导，且落一条 master 操作日志', async () => {
    const { service, repo, operateSrv } = serviceOf();

    await service.master(7, 21, ['parent'], 88);

    const [, patch] = updateArgsOf(repo);
    expect(patch['status']).toBe('mastered');
    expect(patch['mastery']).toBe(100);
    expect(patch['masterySource']).toBe('parent');
    expect(operateSrv.create).toHaveBeenCalledWith(
      'wrong_question',
      'master',
      7,
    );
  });

  it('学生自评记为 student，管理员记为 admin', async () => {
    const student = serviceOf();
    await student.service.master(7, 21, ['student'], 88);
    expect(updateArgsOf(student.repo)[1]['masterySource']).toBe('student');

    const admin = serviceOf();
    await admin.service.master(7, 21, ['admin'], 88);
    expect(updateArgsOf(admin.repo)[1]['masterySource']).toBe('admin');
  });

  it('已掌握再标记：幂等，不写库、不记操作', async () => {
    const { service, repo, operateSrv } = serviceOf({
      row: rowOf({ status: 'mastered' }),
    });

    const card = await service.master(7, 21, ['parent'], 88);

    expect(card.status).toBe('mastered');
    expect(repo.update).not.toHaveBeenCalled();
    expect(operateSrv.create).not.toHaveBeenCalled();
  });

  it.each([
    ['draft', '题目尚未确认，不能标记掌握'],
    ['discarded', '题目已丢弃，无法标记掌握'],
  ])('%s 不能标记掌握', async (status, message) => {
    const { service } = serviceOf({
      row: rowOf({ status: status as WrongQuestionEntity['status'] }),
    });

    await expect(service.master(7, 21, ['parent'], 88)).rejects.toThrow(
      message,
    );
  });

  it('并发冲突（affected=0）→ 409', async () => {
    const { service } = serviceOf({ affected: 0 });

    await expect(service.master(7, 21, ['parent'], 88)).rejects.toThrow(
      '题目状态已变化，请刷新后重试',
    );
  });
});

describe('撤销掌握', () => {
  it('回到 confirmed、调度清零，原因落操作日志', async () => {
    const { service, repo, operateSrv } = serviceOf({
      row: rowOf({
        status: 'mastered',
        mastery: 100,
        masterySource: 'parent',
        intervalDays: 20,
        nextReviewAt: NOW,
        easeFactor: 2.4,
      }),
    });

    await service.unmaster(7, 21, { note: '其实还不会' }, 88);

    const [where, patch] = updateArgsOf(repo);
    expect(where['status']).toBe('mastered');
    expect(patch['status']).toBe('confirmed');
    expect(patch['mastery']).toBe(0);
    expect(patch['masterySource']).toBe('');
    expect(patch['intervalDays']).toBe(0);
    expect(patch['nextReviewAt']).toBe(0);
    expect(patch['easeFactor']).toBe(2.5);
    expect(operateSrv.create).toHaveBeenCalledWith(
      'wrong_question',
      'unmaster',
      7,
      '其实还不会',
    );
  });

  it('未标记掌握的题重复撤销：幂等，不写库', async () => {
    const { service, repo } = serviceOf({
      row: rowOf({ status: 'confirmed' }),
    });

    const card = await service.unmaster(7, 21, {}, 88);

    expect(card.status).toBe('confirmed');
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('复习中 / 草稿 / 已丢弃不能撤销掌握', async () => {
    for (const status of ['reviewing', 'draft', 'discarded'] as const) {
      const { service } = serviceOf({ row: rowOf({ status }) });
      await expect(service.unmaster(7, 21, {}, 88)).rejects.toThrow(
        '题目尚未标记掌握',
      );
    }
  });

  it('并发冲突（affected=0）→ 409', async () => {
    const { service } = serviceOf({
      row: rowOf({ status: 'mastered' }),
      affected: 0,
    });

    await expect(service.unmaster(7, 21, {}, 88)).rejects.toThrow(
      '题目状态已变化，请刷新后重试',
    );
  });
});
