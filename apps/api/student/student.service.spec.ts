// 外部依赖
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import {
  RELATION_ACTIVE,
  RELATION_PARENT,
  RELATION_REVOKED,
  RELATION_SOURCE_ADMIN,
  StudentRelationEntity,
} from './student-relation.entity.js';
import { StudentEntity } from './student.entity.js';
import { StudentService } from './student.service.js';

/**
 * 造一条学生档案
 *
 * @param partial 覆盖字段
 * @returns 学生实体
 */
function studentOf(partial: Partial<StudentEntity> = {}): StudentEntity {
  return {
    id: 1,
    name: '小明',
    grade: '八年级',
    accountUserId: null,
    createdByUserId: 0,
    create: { userId: 0, at: 100 },
    update: { userId: 0, operate: 'create', operateId: 0, reqId: 0, at: 100 },
    ...partial,
  } as StudentEntity;
}

/**
 * 组装被测服务
 *
 * @param options 当前账号角色与学生/关联数据
 * @returns 被测服务与替身
 */
function serviceOf(
  options: {
    roles?: string[];
    students?: StudentEntity[];
    relations?: { studentId: number; relation: string }[];
    ownStudentId?: number | null;
    /** 已绑定该账号的档案ID（用于绑定冲突用例） */
    boundStudentId?: number;
    /** 目标账号缺失的账号ID */
    accountMissing?: number;
    /** 目标账号的角色，默认 student */
    accountRoles?: string[];
  } = {},
) {
  /** 角色 */
  const roles = options.roles ?? [];
  /** 学生数据 */
  const students = options.students ?? [];
  /** 关联数据 */
  const relations = options.relations ?? [];
  /** 学生仓储替身 */
  const studentRepository = {
    find: vi.fn(async (_arg: unknown) => students),
    findOne: vi.fn(async (arg: { where: Record<string, unknown> }) => {
      if ('accountUserId' in arg.where) {
        const own = options.boundStudentId ?? options.ownStudentId;
        return own ? { id: own } : null;
      }
      return students.find((row) => row.id === arg.where['id']) ?? null;
    }),
    insert: vi.fn(async (_value: unknown) => ({ identifiers: [{ id: 99 }] })),
    update: vi.fn(async (_criteria: unknown, _value: unknown) => ({
      affected: 1,
    })),
  };
  /** 关联仓储替身 */
  const relationRepository = {
    find: vi.fn(async (_arg: unknown) => relations),
    findOne: vi.fn(async (_arg: unknown) => null),
    insert: vi.fn(async (_value: unknown) => ({ identifiers: [{ id: 1 }] })),
    update: vi.fn(async (_criteria: unknown, _value: unknown) => ({
      affected: 1,
    })),
  };
  /** 用户服务替身 */
  const userSrv = {
    show: vi.fn(async (id: number) => {
      if (options.accountMissing === id) {
        return null;
      }
      return {
        id,
        roles: id === 5 ? (options.accountRoles ?? ['student']) : roles,
      };
    }),
  };
  /** 被测服务 */
  const service = new StudentService(
    studentRepository as never,
    relationRepository as never,
    userSrv as never,
  );
  return { service, studentRepository, relationRepository, userSrv };
}

describe('学生服务的数据隔离', () => {
  it('家长列表只带关联学生的 ID 条件', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['parent'],
      students: [studentOf({ id: 9 })],
      relations: [
        { studentId: 9, relation: 'parent' },
        { studentId: 3, relation: 'parent' },
      ],
    });

    await service.list(2, {});

    /** 查询条件 */
    const arg = studentRepository.find.mock.calls[0][0] as {
      where: { id?: { value: number[] } };
    };
    expect(arg.where.id?.value).toEqual([3, 9]);
  });

  it('管理员列表不带 ID 条件', async () => {
    const { service, studentRepository } = serviceOf({ roles: ['admin'] });

    await service.list(1, {});

    /** 查询条件 */
    const arg = studentRepository.find.mock.calls[0][0] as {
      where: { id?: unknown };
    };
    expect(arg.where.id).toBeUndefined();
  });

  it('学生读别人的档案抛 404，且不查库', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['student'],
      ownStudentId: 42,
      students: [studentOf({ id: 43 })],
    });

    await expect(service.show(7, 43)).rejects.toBeInstanceOf(NotFoundException);
    // 越权判断在查库之前就短路 —— 不给「这个 ID 是否存在」的探测机会。
    // 注：`scopeOf` 自己会查一次 `where.accountUserId`（找该账号的学生档案），
    // 所以断言的是「没有按 id 去查目标学生」，不是「完全没查库」。
    const lookedUpTarget = studentRepository.findOne.mock.calls.some(
      (call) => 'id' in (call[0] as { where: Record<string, unknown> }).where,
    );
    expect(lookedUpTarget).toBe(false);
  });

  it('学生读自己的档案成功', async () => {
    const { service } = serviceOf({
      roles: ['student'],
      ownStudentId: 42,
      students: [studentOf({ id: 42, name: '小红' })],
    });

    const view = await service.show(7, 42);

    expect(view).toMatchObject({ id: 42, name: '小红' });
  });

  it('学生不能建档', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['student'],
      ownStudentId: 42,
    });

    await expect(service.create(7, { name: '小明' }, 1)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(studentRepository.insert).not.toHaveBeenCalled();
  });

  it('家长建档后自动绑定，否则建完自己看不见', async () => {
    const { service, relationRepository } = serviceOf({ roles: ['parent'] });

    const view = await service.create(
      2,
      { name: ' 小明 ', grade: '八年级' },
      1,
    );

    expect(view).toMatchObject({
      id: 99,
      name: '小明',
      grade: '八年级',
      accountUserId: null,
    });
    expect(relationRepository.insert).toHaveBeenCalledTimes(1);
    /** 绑定内容 */
    const row = relationRepository.insert.mock.calls[0][0] as {
      studentId: number;
      userId: number;
      status: string;
    };
    expect(row).toMatchObject({ studentId: 99, userId: 2, status: 'active' });
  });
});

describe('按 ID 直取学生（Key 通道专用）', () => {
  it('不判权限、不查账号角色，直接按 id 查库', async () => {
    const { service, studentRepository, userSrv } = serviceOf({
      // 注：故意给一个没有任何权限的角色 —— showById 不该看它
      roles: [],
      students: [studentOf({ id: 3, name: '戚泽然' })],
    });

    const view = await service.showById(3);

    expect(view).toMatchObject({ id: 3, name: '戚泽然' });
    expect(userSrv.show).not.toHaveBeenCalled();
    /** 查询条件 */
    const arg = studentRepository.findOne.mock.calls[0][0] as {
      where: { id: number };
    };
    expect(arg.where).toEqual({ id: 3 });
  });

  it('学生不存在时返回 null（由调用方决定 404 还是空值）', async () => {
    const { service } = serviceOf({ students: [] });

    await expect(service.showById(404)).resolves.toBeNull();
  });
});

describe('学生列表的关键字查询', () => {
  it('去掉首尾空白后用 ILIKE（英文名也要能忽略大小写）', async () => {
    const { service, studentRepository } = serviceOf({ roles: ['admin'] });

    await service.list(1, { keyword: ' Qi ' });

    /** 查询条件里的 name */
    const arg = studentRepository.find.mock.calls[0][0] as {
      where: { name?: { _type: string; _value: string } };
    };
    expect(arg.where.name?._type).toBe('ilike');
    expect(arg.where.name?._value).toBe('%Qi%');
  });

  it('纯空白关键字等同不筛选（不能变成 `%%` 之外的多余条件）', async () => {
    const { service, studentRepository } = serviceOf({ roles: ['admin'] });

    await service.list(1, { keyword: '   ' });

    /** 查询条件 */
    const arg = studentRepository.find.mock.calls[0][0] as {
      where: { name?: unknown };
    };
    expect(arg.where.name).toBeUndefined();
  });
});

describe('修改学生档案', () => {
  it('管理员改档时去首尾空白，并记下操作类型与请求ID', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7, name: '小明' })],
    });

    await service.update(1, 7, { name: ' 小红 ', grade: ' 九年级 ' }, 88);

    /** 更新条件与内容 */
    const [criteria, value] = studentRepository.update.mock.calls[0] as [
      { id: number },
      { name: string; grade: string; update: Record<string, unknown> },
    ];
    expect(criteria).toEqual({ id: 7 });
    expect(value.name).toBe('小红');
    expect(value.grade).toBe('九年级');
    expect(value.update).toMatchObject({ operate: 'update', reqId: 88 });
  });

  it('只传一个字段时不动另一个字段（避免把年级清空）', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });

    await service.update(1, 7, { name: '小红' }, 88);

    /** 更新内容 */
    const [, value] = studentRepository.update.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(value.name).toBe('小红');
    expect('grade' in value).toBe(false);
  });

  it('家长改别人名下的学生 → 404 且不写库', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['parent'],
      students: [studentOf({ id: 9 })],
    });

    await expect(
      service.update(2, 9, { name: '小红' }, 88),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(studentRepository.update).not.toHaveBeenCalled();
  });

  it('学生不能改档（连自己的也不行）→ 403', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['student'],
      ownStudentId: 42,
      students: [studentOf({ id: 42 })],
    });

    await expect(
      service.update(7, 42, { name: '小红' }, 88),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(studentRepository.update).not.toHaveBeenCalled();
  });
});

describe('关联账号的查询与维护', () => {
  /**
   * 造一条关联记录
   *
   * @param partial 覆盖字段
   * @returns 关联实体
   */
  function relationOf(
    partial: Partial<StudentRelationEntity> = {},
  ): StudentRelationEntity {
    return {
      id: 5,
      studentId: 7,
      userId: 2,
      relation: RELATION_PARENT,
      status: RELATION_ACTIVE,
      source: RELATION_SOURCE_ADMIN,
      confirmedAt: 1000,
      revokedAt: 0,
      ...partial,
    } as StudentRelationEntity;
  }

  /**
   * 构造用户查询替身：区分「当前操作人」与「被关联的账号」
   *
   * @param actingId 当前操作人的ID
   * @param actingRoles 当前操作人的角色
   * @param target 被关联账号，null 表示不存在
   * @returns userSrv.show 的实现
   */
  function showOf(
    actingId: number,
    actingRoles: string[],
    target: { id: number; roles: string[] } | null,
  ) {
    return async (id: number) => {
      if (id === actingId) {
        return { id, roles: actingRoles };
      }
      return target && id === target.id ? { ...target } : null;
    };
  }

  it('非管理员看关联列表 → 403', async () => {
    const { service, relationRepository } = serviceOf({ roles: ['parent'] });

    await expect(service.relationsOf(2, 7)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(relationRepository.find).not.toHaveBeenCalled();
  });

  it('管理员看关联列表时按学生过滤', async () => {
    const { service, relationRepository } = serviceOf({ roles: ['admin'] });
    relationRepository.find.mockResolvedValue([relationOf()]);

    const rows = await service.relationsOf(1, 7);

    expect(rows[0]).toMatchObject({
      id: 5,
      userId: 2,
      relation: RELATION_PARENT,
      status: RELATION_ACTIVE,
      confirmedAt: 1000,
    });
    /** 查询条件 */
    const arg = relationRepository.find.mock.calls[0][0] as {
      where: { studentId: number };
    };
    expect(arg.where.studentId).toBe(7);
  });

  it('绑定给不存在的学生 → 404', async () => {
    const { service } = serviceOf({ roles: ['admin'], students: [] });

    await expect(
      service.bind(1, 404, { userId: 2 }, 88),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('绑定的目标账号不存在 → 400', async () => {
    const { service, userSrv, relationRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });
    userSrv.show.mockImplementation(
      showOf(1, ['admin'], null) as unknown as (id: number) => Promise<unknown>,
    );

    await expect(
      service.bind(1, 7, { userId: 2 }, 88),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(relationRepository.insert).not.toHaveBeenCalled();
  });

  it('只能关联家长账号（学生账号不能绑成家长）→ 400', async () => {
    const { service, userSrv, relationRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });
    userSrv.show.mockImplementation(
      showOf(1, ['admin'], {
        id: 2,
        roles: ['student'],
      }) as unknown as (id: number) => Promise<unknown>,
    );

    await expect(
      service.bind(1, 7, { userId: 2 }, 88),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(relationRepository.insert).not.toHaveBeenCalled();
  });

  it('首次绑定写入 active 行，source 记为管理员手工（不是"学生出码"）', async () => {
    const { service, userSrv, relationRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });
    userSrv.show.mockImplementation(
      showOf(1, ['admin'], {
        id: 2,
        roles: ['parent'],
      }) as unknown as (id: number) => Promise<unknown>,
    );
    // 第一次查「有没有既有关系」→ 没有；写入后按 id 复查 → 拿到新建的行
    relationRepository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(relationOf({ confirmedAt: 1795782030833 }));

    const view = await service.bind(1, 7, { userId: 2 }, 88);

    /** 写入的关联行 */
    const row = relationRepository.insert.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(row).toMatchObject({
      studentId: 7,
      userId: 2,
      relation: RELATION_PARENT,
      status: RELATION_ACTIVE,
      source: RELATION_SOURCE_ADMIN,
      revokedAt: 0,
    });
    expect(view.id).toBe(5);
  });

  it('重复绑定幂等：已有 active 行时不再插新行（唯一索引也不允许）', async () => {
    const { service, userSrv, relationRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });
    userSrv.show.mockImplementation(
      showOf(1, ['admin'], {
        id: 2,
        roles: ['parent'],
      }) as unknown as (id: number) => Promise<unknown>,
    );
    relationRepository.findOne.mockResolvedValue(relationOf());

    const view = await service.bind(1, 7, { userId: 2 }, 88);

    expect(relationRepository.insert).not.toHaveBeenCalled();
    expect(relationRepository.update).not.toHaveBeenCalled();
    expect(view.id).toBe(5);
  });

  it('曾经解除过的关系重新激活同一行，保留历史而不是插新行', async () => {
    const { service, userSrv, relationRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 7 })],
    });
    userSrv.show.mockImplementation(
      showOf(1, ['admin'], {
        id: 2,
        roles: ['parent'],
      }) as unknown as (id: number) => Promise<unknown>,
    );
    relationRepository.findOne
      .mockResolvedValueOnce(
        relationOf({ status: RELATION_REVOKED, revokedAt: 1700 }),
      )
      .mockResolvedValueOnce(relationOf({ revokedAt: 0 }));

    await service.bind(1, 7, { userId: 2 }, 88);

    /** 重新激活写入的内容 */
    const [, value] = relationRepository.update.mock.calls[0] as [
      { id: number },
      Record<string, unknown>,
    ];
    expect(value).toMatchObject({
      status: RELATION_ACTIVE,
      revokedAt: 0,
      update: expect.objectContaining({ operate: 'bind' }),
    });
    expect(relationRepository.insert).not.toHaveBeenCalled();
  });

  it('解除关联置为 revoked 并记录时间，不删行', async () => {
    const { service, relationRepository } = serviceOf({ roles: ['admin'] });
    relationRepository.findOne.mockResolvedValue(relationOf());

    await expect(service.unbind(1, 7, 5, 88)).resolves.toEqual({ ok: true });

    /** 更新条件与内容 */
    const [criteria, value] = relationRepository.update.mock.calls[0] as [
      { id: number },
      Record<string, unknown>,
    ];
    expect(criteria).toEqual({ id: 5 });
    expect(value.status).toBe(RELATION_REVOKED);
    expect(value.revokedAt).toBeGreaterThan(0);
    expect(value.update).toMatchObject({ operate: 'unbind', reqId: 88 });
  });

  it('解除不存在的关联（或不属于该学生的关联）→ 404', async () => {
    const { service, relationRepository } = serviceOf({ roles: ['admin'] });
    relationRepository.findOne.mockResolvedValue(null);

    await expect(service.unbind(1, 7, 99, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(relationRepository.update).not.toHaveBeenCalled();
  });
});

describe('绑定登录账号', () => {
  it('管理员把学生账号绑到档案', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1 })],
    });

    await service.bindAccount(9, 1, 5, 88);

    expect(studentRepository.update).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({ accountUserId: 5 }),
    );
  });

  it('非管理员不能绑定', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['parent'],
      students: [studentOf({ id: 1 })],
    });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(studentRepository.update).not.toHaveBeenCalled();
  });

  it('学生不存在 → 404', async () => {
    const { service } = serviceOf({ roles: ['admin'], students: [] });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('账号不存在 → 404', async () => {
    const { service } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1 })],
      accountMissing: 5,
    });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('目标账号不是学生角色 → 400（家长账号绑上去不会变成学生）', async () => {
    const { service } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1 })],
      accountRoles: ['parent'],
    });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('账号已绑定其它学生 → 409', async () => {
    const { service } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1 })],
      boundStudentId: 2,
    });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toThrow(
      '该账号已绑定其它学生',
    );
  });

  it('重复绑定同一账号：幂等，不再写库', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1, accountUserId: 5 })],
    });

    await service.bindAccount(9, 1, 5, 88);

    expect(studentRepository.update).not.toHaveBeenCalled();
  });

  it('并发唯一冲突（23505）翻译成 409，而不是 500', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1 })],
    });
    studentRepository.update.mockRejectedValueOnce({ code: '23505' });

    await expect(service.bindAccount(9, 1, 5, 88)).rejects.toThrow(
      '该账号已绑定其它学生',
    );
  });
});

describe('解除账号绑定', () => {
  it('管理员解除绑定，账号置空', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1, accountUserId: 5 })],
    });

    await service.unbindAccount(9, 1, 88);

    expect(studentRepository.update).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({ accountUserId: null }),
    );
  });

  it('本来没绑：幂等，不再写库', async () => {
    const { service, studentRepository } = serviceOf({
      roles: ['admin'],
      students: [studentOf({ id: 1, accountUserId: null })],
    });

    await service.unbindAccount(9, 1, 88);

    expect(studentRepository.update).not.toHaveBeenCalled();
  });

  it('非管理员不能解绑', async () => {
    const { service } = serviceOf({
      roles: ['parent'],
      students: [studentOf({ id: 1, accountUserId: 5 })],
    });

    await expect(service.unbindAccount(9, 1, 88)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('取自己的档案ID', () => {
  it('账号绑定了档案 → 返回该档案ID', async () => {
    const { service } = serviceOf({ ownStudentId: 12 });

    await expect(service.ownStudentIdOf(5)).resolves.toBe(12);
  });

  it('未绑定 → 403（只有绑了档案的账号才谈得上自助签 Key）', async () => {
    const { service } = serviceOf({ ownStudentId: null });

    await expect(service.ownStudentIdOf(5)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
