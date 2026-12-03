// 外部依赖
import { NotFoundException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { StudentScope } from '../student/student.scope.js';
import type { StudentService } from '../student/student.service.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import { WrongQuestionQueryService } from './wrong-question.query.service.js';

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
    options: [
      { key: 'A', text: '1/2' },
      { key: 'B', text: '2/3' },
    ],
    answer: 'B',
    studentAnswer: 'A',
    answerStruck: false,
    complete: true,
    verdict: 'wrong',
    nodeIds: ['kp-1'],
    causeTags: ['calc'],
    difficulty: 3,
    confidence: 0.9,
    status: 'draft',
    mastery: 0,
    masterySource: '',
    reviewCount: 0,
    lastReviewAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    create: { userId: 1, at: 1_700_000_000_000 },
    update: {
      userId: 1,
      operate: 'create',
      operateId: 3,
      reqId: 9,
      at: 1_700_000_000_111,
    },
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 可见范围、返回的行与总数
 * @returns 被测服务与两个替身
 */
function serviceOf(
  options: {
    scope?: StudentScope;
    rows?: WrongQuestionEntity[];
    total?: number;
    row?: WrongQuestionEntity | null;
  } = {},
) {
  /** 错题仓储替身 */
  const questionRepository = {
    findAndCount: vi.fn(async (_arg: unknown) => [
      options.rows ?? [],
      options.total ?? options.rows?.length ?? 0,
    ]),
    findOne: vi.fn(
      async (_arg: unknown): Promise<WrongQuestionEntity | null> =>
        options.row ?? null,
    ),
  };
  /** 学生服务替身，注：只提供 scopeOf */
  const studentSrv = {
    scopeOf: vi.fn(
      async (_userId: number): Promise<StudentScope> =>
        options.scope ?? { all: true, studentIds: [] },
    ),
  };
  return {
    service: new WrongQuestionQueryService(
      questionRepository as never,
      studentSrv as unknown as StudentService,
    ),
    questionRepository,
    studentSrv,
  };
}

/**
 * 取 findAndCount 的调用参数
 *
 * @param fn 仓储替身方法
 * @returns 第一个参数
 */
function argOf(fn: { mock: { calls: unknown[][] } }): {
  where: Record<string, unknown>;
  order: Record<string, string>;
  skip: number;
  take: number;
} {
  return fn.mock.calls[0][0] as never;
}

describe('错题列表', () => {
  it('管理员不限范围：不带 studentId 条件，默认排除丢弃的题', async () => {
    const { service, questionRepository } = serviceOf({ rows: [rowOf()] });

    await service.list(1, {});

    const arg = argOf(questionRepository.findAndCount);
    expect(arg.where.studentId).toBeUndefined();
    const status = arg.where.status as FindOperator<string>;
    expect(status.type).toBe('not');
    expect(status.value).toBe('discarded');
    expect(arg.order).toEqual({ id: 'DESC' });
  });

  it('draft=false 时排除草稿与丢弃（学生端只看到确认过的题）', async () => {
    const { service, questionRepository } = serviceOf({ rows: [rowOf()] });

    await service.list(9, { draft: false });

    const status = argOf(questionRepository.findAndCount).where
      .status as FindOperator<string[]>;
    expect(status.type).toBe('not');
    // 注：TypeORM 会把 `Not(In([...]))` 拍平成 `not` + 数组（对应 SQL 的 NOT IN）
    expect(status.value).toEqual(['draft', 'discarded']);
  });

  it('draft=true 时只看草稿', async () => {
    const { service, questionRepository } = serviceOf({ rows: [rowOf()] });

    await service.list(9, { draft: true });

    expect(argOf(questionRepository.findAndCount).where.status).toBe('draft');
  });

  it('nodeId 转成数组包含条件（text[] 用 = ANY，不做模糊匹配）', async () => {
    const { service, questionRepository } = serviceOf({ rows: [rowOf()] });

    await service.list(1, { nodeId: 'math-g8-linear' });

    const nodeIds = argOf(questionRepository.findAndCount).where
      .nodeIds as FindOperator<string>;
    expect(nodeIds.type).toBe('raw');
  });

  it('家长按关联范围过滤：studentId 变成 IN 列表', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [1, 2] },
    });

    await service.list(9, {});

    const studentId = argOf(questionRepository.findAndCount).where
      .studentId as FindOperator<number[]>;
    expect(studentId.type).toBe('in');
    expect(studentId.value).toEqual([1, 2]);
  });

  it('可见范围为空时短路返回空列表，不查库（IN () 是语法错误）', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [] },
    });

    const result = await service.list(9, {});

    expect(result).toEqual({ total: 0, data: [] });
    expect(questionRepository.findAndCount).not.toHaveBeenCalled();
  });

  it('显式筛一个看不见的学生 → 404，且不查库（不泄露该学生是否存在）', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [1] },
    });

    await expect(service.list(9, { studentId: 2 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(questionRepository.findAndCount).not.toHaveBeenCalled();
  });

  it('显式筛自己名下的学生 → 精确匹配单个 studentId', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [1, 2] },
    });

    await service.list(9, { studentId: 2 });

    expect(argOf(questionRepository.findAndCount).where.studentId).toBe(2);
  });

  it('显式传 status 时不叠加「排除丢弃」（否则 discarded 永远查不到）', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, { status: 'discarded' });

    expect(argOf(questionRepository.findAndCount).where.status).toBe(
      'discarded',
    );
  });

  it('判定与题干关键字都进条件，关键字两端去空白', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, { verdict: 'wrong', keyword: '  分数  ' });

    const arg = argOf(questionRepository.findAndCount);
    expect(arg.where.verdict).toBe('wrong');
    const stem = arg.where.stem as FindOperator<string>;
    expect(stem.value).toBe('%分数%');
  });

  it('纯空白关键字不产生条件', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, { keyword: '   ' });

    expect(argOf(questionRepository.findAndCount).where.stem).toBeUndefined();
  });

  it('分页：默认第 1 页 20 条', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, {});

    const arg = argOf(questionRepository.findAndCount);
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(20);
  });

  it('分页：页码换算成 skip，ps 超上限被夹到 100', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, { pi: 3, ps: 1000 });

    const arg = argOf(questionRepository.findAndCount);
    expect(arg.skip).toBe(200);
    expect(arg.take).toBe(100);
  });

  it('分页：非法页参数回落到默认值', async () => {
    const { service, questionRepository } = serviceOf();

    await service.list(1, { pi: 0, ps: -5 });

    const arg = argOf(questionRepository.findAndCount);
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(20);
  });

  it('返回总条数与视图，视图不含 update 元数据', async () => {
    const { service } = serviceOf({ rows: [rowOf()], total: 42 });

    const result = await service.list(1, {});

    expect(result.total).toBe(42);
    expect(result.data[0].id).toBe(21);
    expect(result.data[0].createdAt).toBe(1_700_000_000_000);
    expect(result.data[0].updatedAt).toBe(1_700_000_000_111);
    expect(result.data[0]).not.toHaveProperty('update');
  });
});

describe('错题详情', () => {
  it('题目不存在 → 404', async () => {
    const { service } = serviceOf({ row: null });

    await expect(service.show(1, 21)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('别人的题 → 404，文案与「不存在」一致（不泄露存在性）', async () => {
    const { service } = serviceOf({
      scope: { all: false, studentIds: [9] },
      row: rowOf({ studentId: 1 }),
    });

    await expect(service.show(9, 21)).rejects.toThrow('错题不存在');
  });

  it('可见范围内返回完整视图（含选项与错因）', async () => {
    const { service } = serviceOf({ row: rowOf() });

    const view = await service.show(1, 21);

    expect(view).toMatchObject({
      id: 21,
      studentId: 1,
      imageId: 5,
      seq: 2,
      stem: '下列分数中最大的是',
      verdict: 'wrong',
      status: 'draft',
      causeTags: ['calc'],
      nodeIds: ['kp-1'],
    });
    expect(view.options).toEqual([
      { key: 'A', text: '1/2' },
      { key: 'B', text: '2/3' },
    ]);
  });

  it('详情带解析正文，列表只给 hasAnalysis —— 避免 20 条 × 8000 字', async () => {
    /** 带解析的行 */
    const row = rowOf({
      errorAnalysis: '通分时判断错了大小',
      solution: '先通分到 6，再比较分子。',
      thinkingChain: [{ title: '通分', detail: '取分母的最小公倍数 6' }],
      solutionSource: 'agent',
    });

    const detail = await serviceOf({ row }).service.show(1, 21);

    expect(detail).toMatchObject({
      errorAnalysis: '通分时判断错了大小',
      solution: '先通分到 6，再比较分子。',
      solutionSource: 'agent',
    });
    expect(detail.thinkingChain).toHaveLength(1);

    const list = await serviceOf({ rows: [row] }).service.list(1, {});

    expect(list.data[0].hasAnalysis).toBe(true);
    expect(list.data[0]).not.toHaveProperty('solution');
  });

  it('没有解析时 hasAnalysis 为 false（列表据此标「解析待补」）', async () => {
    const { service } = serviceOf({ rows: [rowOf()] });

    const list = await service.list(1, {});

    expect(list.data[0].hasAnalysis).toBe(false);
  });
});
