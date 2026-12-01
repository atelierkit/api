// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT } from '@shared';
import { WrongQuestionController } from './wrong-question.controller.js';
import type {
  WrongQuestionDiscardDto,
  WrongQuestionUpdateDto,
} from './wrong-question.dto.js';
import type { WrongQuestionQueryDto } from './wrong-question.query.dto.js';
import type { WrongQuestionQueryService } from './wrong-question.query.service.js';
import type { WrongQuestionStateService } from './wrong-question.state.service.js';

/** `Allow` 装饰器写入的元数据键，注：见 `shared/common/common.controller.ts` */
const ROLE_KEY = 'role';

/** 可断言角色门禁的方法名 */
type HandlerName = 'list' | 'show' | 'update' | 'confirm' | 'discard';

/**
 * 组装被测控制器
 *
 * @returns 被测控制器与两个服务替身
 */
function controllerOf() {
  /** 查询服务替身 */
  const querySrv = {
    list: vi.fn(async () => ({ total: 0, data: [] })),
    show: vi.fn(async () => ({ id: 21 })),
  };
  /** 状态变更服务替身 */
  const stateSrv = {
    update: vi.fn(async () => ({ id: 21, status: 'draft' })),
    confirm: vi.fn(async () => ({ id: 21, status: 'confirmed' })),
    discard: vi.fn(async () => ({ id: 21, status: 'discarded' })),
  };
  return {
    controller: new WrongQuestionController(
      querySrv as unknown as WrongQuestionQueryService,
      stateSrv as unknown as WrongQuestionStateService,
    ),
    querySrv,
    stateSrv,
  };
}

/**
 * 取原型上的方法
 *
 * @param name 方法名
 * @returns 方法引用，用于读它身上的元数据
 */
function handlerOf(name: HandlerName): () => void {
  return Object.getOwnPropertyDescriptor(
    WrongQuestionController.prototype,
    name,
  )?.value as () => void;
}

describe('错题查询控制器', () => {
  it('列表把当前用户ID与查询条件原样交给服务', async () => {
    const { controller, querySrv } = controllerOf();
    /** 查询条件 */
    const query: WrongQuestionQueryDto = { pi: 2, ps: 10, status: 'draft' };

    await controller.list(7, query);

    expect(querySrv.list).toHaveBeenCalledWith(7, query);
  });

  it('详情把当前用户ID与题目ID原样交给服务', async () => {
    const { controller, querySrv } = controllerOf();

    await controller.show(7, 21);

    expect(querySrv.show).toHaveBeenCalledWith(7, 21);
  });
});

describe('错题状态控制器', () => {
  it('修正把当前用户ID、题目ID、提交内容、请求ID 交给服务', async () => {
    const { controller, stateSrv } = controllerOf();
    /** 提交内容 */
    const values: WrongQuestionUpdateDto = { stem: '新题干', difficulty: 4 };

    await controller.update(7, 21, values, 88);

    expect(stateSrv.update).toHaveBeenCalledWith(7, 21, values, 88);
  });

  it('确认只传身份与请求ID（状态动作不需要附加参数）', async () => {
    const { controller, stateSrv } = controllerOf();

    await controller.confirm(7, 21, 88);

    expect(stateSrv.confirm).toHaveBeenCalledWith(7, 21, 88);
  });

  it('丢弃把原因一并交给服务', async () => {
    const { controller, stateSrv } = controllerOf();
    /** 丢弃原因 */
    const values: WrongQuestionDiscardDto = { reason: '重复录入' };

    await controller.discard(7, 21, values, 88);

    expect(stateSrv.discard).toHaveBeenCalledWith(7, 21, values, 88);
  });
});

describe('路由守卫声明', () => {
  it('五条路由都放行 admin / parent / student —— 数据隔离在服务层', () => {
    // 注：这里断言的是"角色门禁没漏配"，越权由 scopeOf() + 404 兜底，
    // 两者缺一不可（只配角色 = 家长之间可以互看）
    const names: HandlerName[] = [
      'list',
      'show',
      'update',
      'confirm',
      'discard',
    ];
    for (const name of names) {
      expect(Reflect.getMetadata(ROLE_KEY, handlerOf(name))).toEqual([
        ROLE_ADMIN,
        ROLE_PARENT,
        ROLE_STUDENT,
      ]);
    }
  });
});
