// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT } from '@shared';
import { StatsController } from './stats.controller.js';
import type {
  StatsKnowledgeQueryDto,
  StatsOverviewQueryDto,
} from './stats.query.dto.js';
import type { StatsService } from './stats.service.js';

/** `Allow` 装饰器写入的元数据键 */
const ROLE_KEY = 'role';

/** 可断言角色门禁的方法名 */
type HandlerName = 'overview' | 'knowledge';

/**
 * 组装被测控制器
 *
 * @returns 控制器与服务替身
 */
function controllerOf() {
  /** 统计服务替身 */
  const statsSrv = {
    overview: vi.fn(async () => ({ total: 0 })),
    knowledge: vi.fn(async () => ({ total: 0, data: [] })),
  };
  return {
    controller: new StatsController(statsSrv as unknown as StatsService),
    statsSrv,
  };
}

/**
 * 取原型上的方法
 *
 * @param name 方法名
 * @returns 方法引用
 */
function handlerOf(name: HandlerName): () => void {
  return Object.getOwnPropertyDescriptor(
    StatsController.prototype,
    name,
  )?.value as () => void;
}

describe('统计控制器', () => {
  it('总览把用户ID与查询条件交给服务', async () => {
    const { controller, statsSrv } = controllerOf();
    /** 查询条件 */
    const query: StatsOverviewQueryDto = { studentId: 2, days: 30 };

    await controller.overview(7, query);

    expect(statsSrv.overview).toHaveBeenCalledWith(7, query);
  });

  it('知识点分布把用户ID与查询条件交给服务', async () => {
    const { controller, statsSrv } = controllerOf();
    /** 查询条件 */
    const query: StatsKnowledgeQueryDto = { studentId: 2 };

    await controller.knowledge(7, query);

    expect(statsSrv.knowledge).toHaveBeenCalledWith(7, query);
  });

  it('两个查询都放行三种角色，数据隔离靠服务层', () => {
    const allowed = [ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT];

    expect(Reflect.getMetadata(ROLE_KEY, handlerOf('overview'))).toEqual(
      allowed,
    );
    expect(Reflect.getMetadata(ROLE_KEY, handlerOf('knowledge'))).toEqual(
      allowed,
    );
  });
});
