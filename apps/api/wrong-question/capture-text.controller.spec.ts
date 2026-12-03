// 外部依赖
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { API_KEY_ONLY, API_KEY_SCOPE, SCOPE_WQ_WRITE } from '@shared';
import { CaptureTextController } from './capture-text.controller.js';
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
    createTextBatch: vi.fn(async () => [
      { id: 41, seq: 0, status: 'confirmed' },
    ]),
  };
  return {
    controller: new CaptureTextController(
      questionSrv as unknown as WrongQuestionService,
    ),
    questionSrv,
  };
}

describe('纯文字录入', () => {
  it('提交内容、Key 里的学生ID、请求ID 原样交给服务', async () => {
    const { controller, questionSrv } = controllerOf();
    /** 提交内容 */
    const values: QuestionBatchDto = {
      items: [
        {
          seq: 0,
          type: 'solve',
          stem: '已知 x²-2x-3=0，求 x。',
          complete: true,
          verdict: 'wrong',
          confidence: 0.9,
        },
      ],
    };

    await controller.submit(values, 3, 88);

    expect(questionSrv.createTextBatch).toHaveBeenCalledWith(3, values, 88);
  });

  it('返回值原样透出（与图片链路同一形状，客户端不必写两套解析）', async () => {
    const { controller } = controllerOf();

    const result = await controller.submit(
      { items: [] as QuestionBatchDto['items'] },
      3,
      88,
    );

    expect(Array.isArray(result)).toBe(true);
    expect(result[0]).toEqual({ id: 41, seq: 0, status: 'confirmed' });
  });
});

describe('路由守卫声明', () => {
  it('类上标了 ApiKeyOnly（否则全局 TokenGuard 会先拦成 401）', () => {
    expect(Reflect.getMetadata(API_KEY_ONLY, CaptureTextController)).toBe(true);
  });

  it('方法级声明了 wq:write —— 漏了等于任何 Key 都能写', () => {
    const handler = Object.getOwnPropertyDescriptor(
      CaptureTextController.prototype,
      'submit',
    )?.value as () => void;

    expect(Reflect.getMetadata(API_KEY_SCOPE, handler)).toBe(SCOPE_WQ_WRITE);
  });
});
