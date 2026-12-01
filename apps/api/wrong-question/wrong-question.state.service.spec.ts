// 外部依赖
import { ConflictException, NotFoundException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { OperateService } from '@shared';
import type { StudentScope } from '../student/student.scope.js';
import type { StudentService } from '../student/student.service.js';
import { startOfNextDay } from '../review/review.schedule.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import type { WrongQuestionView } from './wrong-question.query.service.js';
import type { WrongQuestionQueryService } from './wrong-question.query.service.js';
import { WrongQuestionStateService } from './wrong-question.state.service.js';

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
    status: 'draft',
    complete: true,
    create: { userId: 1, at: 1 },
    update: { userId: 1, operate: 'create', operateId: 0, reqId: 0, at: 1 },
    ...partial,
  } as WrongQuestionEntity;
}

/**
 * 组装被测服务
 *
 * @param options 可见范围、题目、写库影响行数
 * @returns 被测服务与四个替身
 */
function serviceOf(
  options: {
    scope?: StudentScope;
    row?: WrongQuestionEntity | null;
    affected?: number;
  } = {},
) {
  /** 错题仓储替身 */
  const questionRepository = {
    findOne: vi.fn(
      async (_arg: unknown): Promise<WrongQuestionEntity | null> =>
        options.row === undefined ? rowOf() : options.row,
    ),
    update: vi.fn(async (_criteria: unknown, _value: unknown) => ({
      affected: options.affected ?? 1,
    })),
  };
  /** 学生服务替身 */
  const studentSrv = {
    scopeOf: vi.fn(
      async (_userId: number): Promise<StudentScope> =>
        options.scope ?? { all: true, studentIds: [] },
    ),
  };
  /** 操作日志替身 */
  const operateSrv = { create: vi.fn(async () => 77) };
  /** 查询服务替身，注：变更后统一由它出视图 */
  const querySrv = {
    show: vi.fn(async (_userId: number, _id: number) => ({ id: 21 })),
  };
  return {
    service: new WrongQuestionStateService(
      questionRepository as never,
      studentSrv as unknown as StudentService,
      operateSrv as unknown as OperateService,
      querySrv as unknown as WrongQuestionQueryService,
    ),
    questionRepository,
    operateSrv,
    querySrv,
  };
}

/**
 * 取 update 的调用参数
 *
 * @param fn 仓储替身方法
 * @returns 条件与写入值
 */
function updateArgsOf(fn: { mock: { calls: unknown[][] } }): {
  criteria: Record<string, unknown>;
  value: Record<string, unknown>;
} {
  const [criteria, value] = fn.mock.calls[0];
  return { criteria: criteria as never, value: value as never };
}

describe('范围校验（写操作）', () => {
  it('题目不存在 → 404，且不写库、不记操作', async () => {
    const { service, questionRepository, operateSrv } = serviceOf({
      row: null,
    });

    await expect(service.confirm(1, 21, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(questionRepository.update).not.toHaveBeenCalled();
    expect(operateSrv.create).not.toHaveBeenCalled();
  });

  it('别人的题 → 404（同一个文案，不泄露存在性），不写库', async () => {
    const { service, questionRepository } = serviceOf({
      scope: { all: false, studentIds: [9] },
      row: rowOf({ studentId: 1 }),
    });

    await expect(
      service.discard(9, 21, { reason: '重复' }, 88),
    ).rejects.toThrow('错题不存在');
    expect(questionRepository.update).not.toHaveBeenCalled();
  });
});

describe('修正（仅草稿）', () => {
  it('草稿可改：条件带 status=draft，写入内容与操作元数据', async () => {
    const { service, questionRepository, querySrv } = serviceOf();

    await service.update(7, 21, { stem: '新题干', difficulty: 4 }, 88);

    const { criteria, value } = updateArgsOf(questionRepository.update);
    expect(criteria).toEqual({ id: 21, status: 'draft' });
    expect(value.stem).toBe('新题干');
    expect(value.difficulty).toBe(4);
    expect(value.update).toMatchObject({
      userId: 7,
      operate: 'update',
      reqId: 88,
    });
    expect(querySrv.show).toHaveBeenCalledWith(7, 21);
  });

  it('已确认的题拒绝修改 → 409，且不写库', async () => {
    const { service, questionRepository } = serviceOf({
      row: rowOf({ status: 'confirmed' }),
    });

    await expect(
      service.update(7, 21, { stem: '新题干' }, 88),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(questionRepository.update).not.toHaveBeenCalled();
  });

  it('写库时状态已被别人改掉（affected=0）→ 409，提示刷新', async () => {
    const { service } = serviceOf({ affected: 0 });

    await expect(service.update(7, 21, { stem: '新题干' }, 88)).rejects.toThrow(
      '题目状态已变化，请刷新后重试',
    );
  });
});

describe('确认', () => {
  it('草稿确认：记一条操作日志，写 confirmed 并把复习排到次日 0 点', async () => {
    const { service, questionRepository, operateSrv } = serviceOf();
    /** 固定时钟，注：不固定就无法断言“次日 0 点” */
    const now = Date.UTC(2026, 10, 29, 2, 0, 0);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);

    try {
      await service.confirm(7, 21, 88);
    } finally {
      clock.mockRestore();
    }

    expect(operateSrv.create).toHaveBeenCalledWith(
      'wrong_question',
      'confirm',
      7,
    );
    const { criteria, value } = updateArgsOf(questionRepository.update);
    const status = criteria.status as FindOperator<string[]>;
    expect(status.type).toBe('in');
    expect(status.value).toEqual(['draft']);
    expect(value.status).toBe('confirmed');
    // 注：确认后的题次日才到期；写成 0 会被队列当成“立即到期”
    expect(value.nextReviewAt).toBe(startOfNextDay(now));
    expect(value.update).toMatchObject({
      userId: 7,
      operate: 'confirm',
      operateId: 77,
      reqId: 88,
    });
  });

  it('已确认的题再确认：幂等返回当前数据，不再写库、不再记操作', async () => {
    const { service, questionRepository, operateSrv, querySrv } = serviceOf({
      row: rowOf({ status: 'confirmed' }),
    });

    await service.confirm(7, 21, 88);

    expect(questionRepository.update).not.toHaveBeenCalled();
    expect(operateSrv.create).not.toHaveBeenCalled();
    expect(querySrv.show).toHaveBeenCalledWith(7, 21);
  });

  it('已丢弃的题不能确认 → 409', async () => {
    const { service } = serviceOf({ row: rowOf({ status: 'discarded' }) });

    await expect(service.confirm(7, 21, 88)).rejects.toThrow(
      '题目已丢弃，无法确认',
    );
  });

  it('题干不完整 → 409（挡住"残缺题干进入复习"）', async () => {
    const { service, questionRepository } = serviceOf({
      row: rowOf({ complete: false }),
    });

    await expect(service.confirm(7, 21, 88)).rejects.toThrow(
      '题干不完整，请重拍后再确认',
    );
    expect(questionRepository.update).not.toHaveBeenCalled();
  });
});

describe('丢弃', () => {
  it('草稿丢弃：原因写进操作日志备注，写 discarded', async () => {
    const { service, questionRepository, operateSrv } = serviceOf();

    await service.discard(7, 21, { reason: '重复录入' }, 88);

    expect(operateSrv.create).toHaveBeenCalledWith(
      'wrong_question',
      'discard',
      7,
      '重复录入',
    );
    const { criteria, value } = updateArgsOf(questionRepository.update);
    const status = criteria.status as FindOperator<string[]>;
    expect(status.value).toEqual(['draft', 'confirmed', 'reviewing']);
    expect(value.status).toBe('discarded');
    expect(value.update).toMatchObject({ operate: 'discard', operateId: 77 });
  });

  it('已确认的题可丢弃', async () => {
    const { service, questionRepository } = serviceOf({
      row: rowOf({ status: 'confirmed' }),
    });

    await service.discard(7, 21, { reason: '录重了' }, 88);

    expect(questionRepository.update).toHaveBeenCalled();
  });

  it('已丢弃的题再丢弃：幂等，不再写库、不再记操作', async () => {
    const { service, questionRepository, operateSrv } = serviceOf({
      row: rowOf({ status: 'discarded' }),
    });

    await service.discard(7, 21, { reason: '重复' }, 88);

    expect(questionRepository.update).not.toHaveBeenCalled();
    expect(operateSrv.create).not.toHaveBeenCalled();
  });

  it('复习中的题可以丢弃 —— 否则误录的题永远清不掉', async () => {
    const { service, questionRepository } = serviceOf({
      row: rowOf({ status: 'reviewing' }),
    });

    await service.discard(7, 21, { reason: '录错了' }, 88);

    const [, value] = questionRepository.update.mock.calls[0] as [
      unknown,
      { status: string },
    ];
    expect(value.status).toBe('discarded');
  });

  it('已掌握的题不能丢弃 → 409', async () => {
    const { service } = serviceOf({ row: rowOf({ status: 'mastered' }) });

    await expect(
      service.discard(7, 21, { reason: '不要了' }, 88),
    ).rejects.toThrow('题目已掌握，如需丢弃请先撤销掌握');
  });

  it('并发冲突（affected=0）→ 409', async () => {
    const { service } = serviceOf({ affected: 0 });

    await expect(
      service.discard(7, 21, { reason: '重复' }, 88),
    ).rejects.toThrow('题目状态已变化，请刷新后重试');
  });
});

describe('返回值形状', () => {
  it('变更成功后统一返回查询服务的视图（与列表/详情同形）', async () => {
    const { service, querySrv } = serviceOf();
    /** 视图替身 */
    const view = { id: 21 } as unknown as WrongQuestionView;
    querySrv.show.mockResolvedValueOnce(view);

    await expect(service.confirm(7, 21, 88)).resolves.toBe(view);
  });
});
