// 外部依赖
import { ConflictException, NotFoundException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { KnowledgePointEntity } from './knowledge-point.entity.js';
import { KnowledgePointService } from './knowledge-point.service.js';

/**
 * 造一个知识点
 *
 * @param partial 覆盖字段
 * @returns 知识点实体
 */
function rowOf(
  partial: Partial<KnowledgePointEntity> = {},
): KnowledgePointEntity {
  return {
    id: 'math-g8-linear',
    name: '一元一次方程',
    subject: '数学',
    grade: '八年级',
    aliases: ['第3章 一元一次方程'],
    sort: 0,
    status: true,
    createdByUserId: 1,
    create: { userId: 1, at: 1_700_000_000_000 },
    update: {
      userId: 1,
      operate: 'create',
      operateId: 0,
      reqId: 0,
      at: 1_700_000_000_111,
    },
    ...partial,
  } as KnowledgePointEntity;
}

/**
 * 组装被测服务
 *
 * @param options 行数据、存在性判定、写库影响行数与抛错
 * @returns 被测服务与仓储替身
 */
function serviceOf(
  options: {
    rows?: KnowledgePointEntity[];
    total?: number;
    exists?: boolean;
    existsSeq?: boolean[];
    row?: KnowledgePointEntity | null;
    affected?: number;
    insertError?: unknown;
    updateError?: unknown;
  } = {},
) {
  /** existsBy 依次返回的判定结果 */
  const existsSeq = [...(options.existsSeq ?? [options.exists ?? false])];
  /** 仓储替身 */
  const pointRepository = {
    findAndCount: vi.fn(async (_arg: unknown) => [
      options.rows ?? [],
      options.total ?? options.rows?.length ?? 0,
    ]),
    findOne: vi.fn(
      async (_arg: unknown): Promise<KnowledgePointEntity | null> =>
        options.row === undefined ? rowOf() : options.row,
    ),
    existsBy: vi.fn(async (_arg: unknown) => existsSeq.shift() ?? false),
    insert: vi.fn(async (_arg: unknown) => {
      if (options.insertError) {
        throw options.insertError;
      }
      return { identifiers: [{ id: 'math-g8-linear' }] };
    }),
    update: vi.fn(async (_criteria: unknown, _value: unknown) => {
      if (options.updateError) {
        throw options.updateError;
      }
      return { affected: options.affected ?? 1 };
    }),
  };
  return {
    service: new KnowledgePointService(pointRepository as never),
    pointRepository,
  };
}

/**
 * 取 findAndCount 的调用参数
 *
 * @param fn 仓储替身方法
 * @returns 第一个参数
 */
function listArgOf(fn: { mock: { calls: unknown[][] } }): {
  where: Record<string, unknown>;
  order: Record<string, string>;
  skip: number;
  take: number;
} {
  return fn.mock.calls[0][0] as never;
}

/** 唯一约束冲突的驱动错误 */
const UNIQUE_ERROR = { driverError: { code: '23505' } };

describe('知识点列表', () => {
  it('按 sort 升序、id 升序，默认第 1 页 20 条', async () => {
    const { service, pointRepository } = serviceOf({ rows: [rowOf()] });

    await service.list({});

    const arg = listArgOf(pointRepository.findAndCount);
    expect(arg.order).toEqual({ sort: 'ASC', id: 'ASC' });
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(20);
  });

  it('不传 status 表示不限（维护页三种都要看得到）', async () => {
    const { service, pointRepository } = serviceOf();

    await service.list({});

    expect(
      listArgOf(pointRepository.findAndCount).where.status,
    ).toBeUndefined();
  });

  it('学科精确匹配、关键字模糊匹配名称', async () => {
    const { service, pointRepository } = serviceOf();

    await service.list({ subject: ' 数学 ', keyword: ' 方程 ' });

    const where = listArgOf(pointRepository.findAndCount).where;
    expect(where.subject).toBe('数学');
    const name = where.name as FindOperator<string>;
    expect(name.value).toBe('%方程%');
  });

  it('status=false 只查停用的', async () => {
    const { service, pointRepository } = serviceOf();

    await service.list({ status: false });

    expect(listArgOf(pointRepository.findAndCount).where.status).toBe(false);
  });

  it('ps 超上限夹到 100，非法页码回落', async () => {
    const { service, pointRepository } = serviceOf();

    await service.list({ pi: 0, ps: 5000 });

    const arg = listArgOf(pointRepository.findAndCount);
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(100);
  });
});

describe('新建知识点', () => {
  it('编码已被占用 → 409（不再往下查重名）', async () => {
    const { service, pointRepository } = serviceOf({
      existsSeq: [true],
    });

    await expect(
      service.create(1, { id: 'math-g8-linear', name: '一元一次方程' }, 88),
    ).rejects.toThrow('知识点编码已存在');
    expect(pointRepository.insert).not.toHaveBeenCalled();
  });

  it('同科同名 → 409', async () => {
    const { service, pointRepository } = serviceOf({
      existsSeq: [false, true],
    });

    await expect(
      service.create(
        1,
        { id: 'kp-new', name: '一元一次方程', subject: '数学' },
        88,
      ),
    ).rejects.toThrow('同一学科下已有同名知识点');
    expect(pointRepository.insert).not.toHaveBeenCalled();
  });

  it('正常新建：写创建/更新元数据，返回视图', async () => {
    const { service, pointRepository } = serviceOf({
      existsSeq: [false, false],
    });

    const view = await service.create(
      7,
      {
        id: 'math-g8-linear',
        name: '一元一次方程',
        subject: '数学',
        aliases: ['第3章 一元一次方程'],
      },
      88,
    );

    const inserted = pointRepository.insert.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(inserted).toMatchObject({
      id: 'math-g8-linear',
      name: '一元一次方程',
      subject: '数学',
      aliases: ['第3章 一元一次方程'],
      sort: 0,
      status: true,
      createdByUserId: 7,
    });
    expect(inserted.create).toMatchObject({ userId: 7 });
    expect(inserted.update).toMatchObject({ operate: 'create', reqId: 88 });
    expect(view.id).toBe('math-g8-linear');
  });

  it('并发窗口里的唯一冲突被翻译成 409（而不是 500）', async () => {
    const { service } = serviceOf({
      existsSeq: [false, false],
      insertError: UNIQUE_ERROR,
    });

    await expect(
      service.create(1, { id: 'kp-new', name: '名称' }, 88),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('非唯一冲突原样抛出（不该被吞成 409）', async () => {
    const boom = new Error('磁盘满了');
    const { service } = serviceOf({
      existsSeq: [false, false],
      insertError: boom,
    });

    await expect(
      service.create(1, { id: 'kp-new', name: '名称' }, 88),
    ).rejects.toBe(boom);
  });
});

describe('修改知识点', () => {
  it('不存在 → 404，且不写库', async () => {
    const { service, pointRepository } = serviceOf({ row: null });

    await expect(
      service.update(1, 'kp-missing', { name: '新名' }, 88),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(pointRepository.update).not.toHaveBeenCalled();
  });

  it('改名后与同科其它知识点重名 → 409', async () => {
    const { service, pointRepository } = serviceOf({
      existsSeq: [true, false],
    });

    await expect(
      service.update(1, 'math-g8-linear', { name: '重复的名字' }, 88),
    ).rejects.toThrow('同一学科下已有同名知识点');
    expect(pointRepository.update).not.toHaveBeenCalled();
  });

  it('只改自己不触发重名（命中自己时放行）', async () => {
    const { service, pointRepository } = serviceOf({
      existsSeq: [true, true],
    });

    await service.update(1, 'math-g8-linear', { name: '一元一次方程' }, 88);

    expect(pointRepository.update).toHaveBeenCalled();
  });

  it('停用只写 status，不删行', async () => {
    const { service, pointRepository } = serviceOf();

    await service.update(1, 'math-g8-linear', { status: false }, 88);

    const value = pointRepository.update.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(value.status).toBe(false);
    expect(value.update).toMatchObject({ operate: 'update', reqId: 88 });
  });

  it('写库时行已被删（affected=0）→ 404', async () => {
    const { service } = serviceOf({ affected: 0 });

    await expect(
      service.update(1, 'math-g8-linear', { name: '新名' }, 88),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('写入撞唯一约束 → 409', async () => {
    const { service } = serviceOf({ updateError: UNIQUE_ERROR });

    await expect(
      service.update(1, 'math-g8-linear', { name: '新名' }, 88),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('视图形状', () => {
  it('不含 update 元数据，时间转成毫秒数字', async () => {
    const { service } = serviceOf({ row: rowOf() });

    const view = await service.show('math-g8-linear');

    expect(view).toMatchObject({
      id: 'math-g8-linear',
      name: '一元一次方程',
      subject: '数学',
      aliases: ['第3章 一元一次方程'],
      status: true,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_111,
    });
    expect(view).not.toHaveProperty('update');
  });
});
