// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT } from '@shared';
import { KnowledgePointController } from './knowledge-point.controller.js';
import type {
  KnowledgePointCreateDto,
  KnowledgePointQueryDto,
  KnowledgePointUpdateDto,
} from './knowledge-point.dto.js';
import type { KnowledgePointService } from './knowledge-point.service.js';

/** `Allow` 装饰器写入的元数据键，注：见 `shared/common/common.controller.ts` */
const ROLE_KEY = 'role';

/**
 * 组装被测控制器
 *
 * @returns 被测控制器与服务替身
 */
function controllerOf() {
  /** 服务替身 */
  const pointSrv = {
    list: vi.fn(async () => ({ total: 0, data: [] })),
    create: vi.fn(async () => ({ id: 'kp-1' })),
    update: vi.fn(async () => ({ id: 'kp-1' })),
  };
  return {
    controller: new KnowledgePointController(
      pointSrv as unknown as KnowledgePointService,
    ),
    pointSrv,
  };
}

/**
 * 取原型上的方法
 *
 * @param name 方法名
 * @returns 方法引用，用于读它身上的元数据
 */
function handlerOf(name: 'list' | 'create' | 'update'): () => void {
  return Object.getOwnPropertyDescriptor(
    KnowledgePointController.prototype,
    name,
  )?.value as () => void;
}

describe('知识点控制器', () => {
  it('列表只把查询条件交给服务（共享词表没有学生维度）', async () => {
    const { controller, pointSrv } = controllerOf();
    /** 查询条件 */
    const query: KnowledgePointQueryDto = { subject: '数学', pi: 1 };

    await controller.list(query);

    expect(pointSrv.list).toHaveBeenCalledWith(query);
  });

  it('新建把当前用户ID、提交内容、请求ID 交给服务', async () => {
    const { controller, pointSrv } = controllerOf();
    /** 提交内容 */
    const values: KnowledgePointCreateDto = {
      id: 'math-g8-linear',
      name: '一元一次方程',
    };

    await controller.create(7, values, 88);

    expect(pointSrv.create).toHaveBeenCalledWith(7, values, 88);
  });

  it('修改把编码作为路径参数交给服务（不是数字ID）', async () => {
    const { controller, pointSrv } = controllerOf();
    /** 提交内容 */
    const values: KnowledgePointUpdateDto = { status: false };

    await controller.update(7, 'math-g8-linear', values, 88);

    expect(pointSrv.update).toHaveBeenCalledWith(
      7,
      'math-g8-linear',
      values,
      88,
    );
  });
});

describe('路由守卫声明', () => {
  it('学生可读不可写（录题/复习要显示知识点名字）', () => {
    expect(Reflect.getMetadata(ROLE_KEY, handlerOf('list'))).toEqual([
      ROLE_ADMIN,
      ROLE_PARENT,
      ROLE_STUDENT,
    ]);
  });

  it('维护（新建/修改）只给 admin 与 parent', () => {
    for (const name of ['create', 'update'] as const) {
      expect(Reflect.getMetadata(ROLE_KEY, handlerOf(name))).toEqual([
        ROLE_ADMIN,
        ROLE_PARENT,
      ]);
    }
  });
});
