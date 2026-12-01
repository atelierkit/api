// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { API_KEY_ONLY, API_KEY_SCOPE, SCOPE_WQ_WRITE } from '@shared';
import { CaptureQuestionController } from './capture-question.controller.js';
import type { QuestionBatchDto } from './wrong-question.dto.js';
import { WrongQuestionService } from './wrong-question.service.js';

/**
 * 组装被测控制器
 *
 * @returns 被测控制器与服务替身
 */
function controllerOf() {
  /** 错题服务替身 */
  const questionSrv = {
    upsertBatch: vi.fn(async () => [{ id: 31, seq: 1, status: 'draft' }]),
  };
  return {
    controller: new CaptureQuestionController(
      questionSrv as unknown as WrongQuestionService,
    ),
    questionSrv,
  };
}

describe('提交切题结果', () => {
  it('图片ID、提交内容、Key 里的学生ID、请求ID 原样交给服务', async () => {
    const { controller, questionSrv } = controllerOf();
    /** 提交内容 */
    const values: QuestionBatchDto = {
      items: [{ seq: 1, type: 'fill', stem: '题干', complete: true }],
    };

    await controller.submit(7, values, 3, 88);

    expect(questionSrv.upsertBatch).toHaveBeenCalledWith(7, 3, values, 88);
  });

  it('返回值原样透出（不做二次包装，agent 按数组下标对齐）', async () => {
    const { controller } = controllerOf();

    const result = await controller.submit(
      7,
      { items: [] as QuestionBatchDto['items'] },
      3,
      88,
    );

    expect(Array.isArray(result)).toBe(true);
    expect(result[0]).toEqual({ id: 31, seq: 1, status: 'draft' });
  });
});

describe('路由守卫声明', () => {
  it('类上标了 ApiKeyOnly（否则全局 TokenGuard 会先拦成 401）', () => {
    expect(Reflect.getMetadata(API_KEY_ONLY, CaptureQuestionController)).toBe(
      true,
    );
  });

  it('方法级声明了 wq:write —— 漏了等于任何 Key 都能写', () => {
    const handler = Object.getOwnPropertyDescriptor(
      CaptureQuestionController.prototype,
      'submit',
    )?.value as () => void;

    expect(Reflect.getMetadata(API_KEY_SCOPE, handler)).toBe(SCOPE_WQ_WRITE);
  });
});
