// 外部依赖
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT } from '@shared';
import { StudentController } from './student.controller.js';
import { StudentService } from './student.service.js';

/**
 * 组装被测控制器
 *
 * @returns 被测控制器与服务替身
 */
function controllerOf() {
  /** 学生服务替身，注：每个方法都回一个可辨认的值，便于断言"原样透传" */
  const studentSrv = {
    list: vi.fn(async (_userId: number, _query: unknown) => [{ id: 1 }]),
    show: vi.fn(async (_userId: number, id: number) => ({ id })),
    create: vi.fn(async (_userId: number, values: { name: string }) => ({
      id: 9,
      name: values.name,
    })),
    update: vi.fn(async (_userId: number, id: number) => ({ id })),
    relationsOf: vi.fn(async (_userId: number, _id: number) => []),
    bind: vi.fn(async () => ({ id: 1, userId: 2 })),
    unbind: vi.fn(async () => ({ ok: true as const })),
    bindAccount: vi.fn(async () => ({ id: 7, accountUserId: 5 })),
    unbindAccount: vi.fn(async () => ({ id: 7, accountUserId: null })),
  };
  return {
    controller: new StudentController(studentSrv as unknown as StudentService),
    studentSrv,
  };
}

describe('StudentController 的参数传递', () => {
  it('列表把登录用户与查询条件交给服务（数据隔离在 scopeOf 里做）', async () => {
    const { controller, studentSrv } = controllerOf();
    const query = { keyword: '戚' };

    expect(await controller.list(2, query)).toEqual([{ id: 1 }]);
    expect(studentSrv.list).toHaveBeenCalledWith(2, query);
  });

  it('详情把登录用户一起传下去 —— 少传就等于绕过可见范围判断', async () => {
    const { controller, studentSrv } = controllerOf();

    expect(await controller.show(2, 7)).toEqual({ id: 7 });
    expect(studentSrv.show).toHaveBeenCalledWith(2, 7);
  });

  it('创建带上请求ID，操作日志要按请求归组', async () => {
    const { controller, studentSrv } = controllerOf();
    const values = { name: '小明', grade: '八年级' };

    expect(await controller.create(2, values, 88)).toEqual({
      id: 9,
      name: '小明',
    });
    expect(studentSrv.create).toHaveBeenCalledWith(2, values, 88);
  });

  it('修改带上学生ID与请求ID', async () => {
    const { controller, studentSrv } = controllerOf();
    const values = { grade: '九年级' };

    await controller.update(2, 7, values, 88);
    expect(studentSrv.update).toHaveBeenCalledWith(2, 7, values, 88);
  });

  it('关联列表、绑定、解绑都带学生ID（防止跨学生操作）', async () => {
    const { controller, studentSrv } = controllerOf();

    await controller.relations(1, 7);
    await controller.bind(1, 7, { userId: 2 }, 88);
    await controller.unbind(1, 7, 3, 88);

    expect(studentSrv.relationsOf).toHaveBeenCalledWith(1, 7);
    expect(studentSrv.bind).toHaveBeenCalledWith(1, 7, { userId: 2 }, 88);
    expect(studentSrv.unbind).toHaveBeenCalledWith(1, 7, 3, 88);
  });

  it('账号绑定与解绑把学生ID与账号ID交给服务', async () => {
    const { controller, studentSrv } = controllerOf();

    await controller.bindAccount(1, 7, { userId: 5 }, 88);
    await controller.unbindAccount(1, 7, 88);

    expect(studentSrv.bindAccount).toHaveBeenCalledWith(1, 7, 5, 88);
    expect(studentSrv.unbindAccount).toHaveBeenCalledWith(1, 7, 88);
  });
});

describe('StudentController 的角色门禁', () => {
  /**
   * 取方法上的角色声明
   *
   * 注：`@Allow()` 用 `SetMetadata` 写在方法函数本身上，读不到就是"没有门禁"。
   * 用索引访问而非 `StudentController.prototype.list` 这种直接引用，避免 lint 的
   * unbound-method（这里只读元数据，不调用方法）
   *
   * @param name 方法名
   * @returns 角色清单
   */
  function rolesOf(name: string): string[] {
    const value = (
      StudentController.prototype as unknown as Record<string, unknown>
    )[name];
    return (Reflect.getMetadata('role', value) as string[] | undefined) ?? [];
  }

  it('读接口三个角色都放行，写接口只放管理员与家长', () => {
    expect(rolesOf('list')).toEqual([ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT]);
    expect(rolesOf('show')).toEqual([ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT]);
    // 注：学生不能给自己或他人建档/改档 —— 这两个接口必须挡住 student
    expect(rolesOf('create')).toEqual([ROLE_ADMIN, ROLE_PARENT]);
    expect(rolesOf('update')).toEqual([ROLE_ADMIN, ROLE_PARENT]);
  });

  it('账号关联只有管理员能动（首期不做邀请码流程）', () => {
    expect(rolesOf('relations')).toEqual([ROLE_ADMIN]);
    expect(rolesOf('bind')).toEqual([ROLE_ADMIN]);
    expect(rolesOf('unbind')).toEqual([ROLE_ADMIN]);
    // 注：绑定登录账号也仅管理员 —— 家长不能决定孩子用哪个账号登录
    expect(rolesOf('bindAccount')).toEqual([ROLE_ADMIN]);
    expect(rolesOf('unbindAccount')).toEqual([ROLE_ADMIN]);
  });

  it('每个接口都声明了角色 —— 漏一个就是所有登录用户都能进', () => {
    const methods = Object.getOwnPropertyNames(
      StudentController.prototype,
    ).filter((name) => name !== 'constructor');
    expect(methods).toHaveLength(9);
    for (const name of methods) {
      expect(rolesOf(name).length).toBeGreaterThan(0);
    }
  });
});
