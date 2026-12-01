// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT } from '@shared';
import { ReviewController } from './review.controller.js';
import type { ReviewResultDto, ReviewUnmasterDto } from './review.dto.js';
import type { ReviewQueueQueryDto } from './review.query.dto.js';
import type { ReviewResultService } from './review.result.service.js';
import type { ReviewService } from './review.service.js';

/** `Allow` 装饰器写入的元数据键 */
const ROLE_KEY = 'role';

/** 可断言角色门禁的方法名 */
type HandlerName = 'queue' | 'summary' | 'result' | 'master' | 'unmaster';

/**
 * 组装被测控制器
 *
 * @returns 控制器与服务替身
 */
function controllerOf() {
  /** 复习服务替身 */
  const reviewSrv = {
    queue: vi.fn(async () => ({ total: 0, data: [] })),
    summary: vi.fn(async () => ({
      due: 0,
      confirmed: 0,
      reviewing: 0,
      mastered: 0,
    })),
  };
  /** 复习结果服务替身 */
  const resultSrv = {
    review: vi.fn(async () => ({ id: 21 })),
    master: vi.fn(async () => ({ id: 21 })),
    unmaster: vi.fn(async () => ({ id: 21 })),
  };
  return {
    controller: new ReviewController(
      reviewSrv as unknown as ReviewService,
      resultSrv as unknown as ReviewResultService,
    ),
    reviewSrv,
    resultSrv,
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
    ReviewController.prototype,
    name,
  )?.value as () => void;
}

describe('复习控制器', () => {
  it('队列把用户ID与查询条件原样交给服务', async () => {
    const { controller, reviewSrv } = controllerOf();
    /** 查询条件 */
    const query: ReviewQueueQueryDto = { studentId: 2, limit: 10 };

    await controller.queue(7, query);

    expect(reviewSrv.queue).toHaveBeenCalledWith(7, query);
  });

  it('概览把用户ID与学生ID交给服务', async () => {
    const { controller, reviewSrv } = controllerOf();

    await controller.summary(7, { studentId: 2 });

    expect(reviewSrv.summary).toHaveBeenCalledWith(7, 2);
  });

  it('提交复习结果把评分与复习次数交给服务', async () => {
    const { controller, resultSrv } = controllerOf();
    /** 提交内容 */
    const values: ReviewResultDto = { grade: 'good', reviewCount: 2 };

    await controller.result(7, 21, values, 88);

    expect(resultSrv.review).toHaveBeenCalledWith(7, 21, values, 88);
  });

  it('标记掌握把角色交给服务（来源由服务层推导）', async () => {
    const { controller, resultSrv } = controllerOf();

    await controller.master(7, 21, ['parent'], 88);

    expect(resultSrv.master).toHaveBeenCalledWith(7, 21, ['parent'], 88);
  });

  it('撤销掌握把原因交给服务', async () => {
    const { controller, resultSrv } = controllerOf();
    /** 撤销原因 */
    const values: ReviewUnmasterDto = { note: '还不会' };

    await controller.unmaster(7, 21, values, 88);

    expect(resultSrv.unmaster).toHaveBeenCalledWith(7, 21, values, 88);
  });

  it('五条路由都放行三种角色，数据隔离靠服务层', () => {
    const allowed = [ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT];
    const names: HandlerName[] = [
      'queue',
      'summary',
      'result',
      'master',
      'unmaster',
    ];
    for (const name of names) {
      expect(Reflect.getMetadata(ROLE_KEY, handlerOf(name))).toEqual(allowed);
    }
  });
});
