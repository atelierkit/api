// 外部依赖
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { SCOPE_WQ_WRITE } from '@shared';
import { CaptureController } from './capture.controller.js';
import { CaptureService } from './capture.service.js';
import { StudentService } from '../student/student.service.js';

/**
 * 组装被测控制器
 *
 * @param name 学生姓名，传 null 表示学生已不存在
 * @returns 被测控制器与两个服务替身
 */
function controllerOf(name: string | null = '戚泽然') {
  /** 采集服务替身 */
  const captureSrv = {
    upload: vi.fn(
      async (_file: unknown, _values: unknown, studentId: number) => ({
        imageId: 9,
        deduped: false,
        imageUrl: '/static/capture/1/x.png',
        studentId,
      }),
    ),
  };
  /** 学生服务替身 */
  const studentSrv = {
    showById: vi.fn(async (id: number) =>
      name === null
        ? null
        : { id, name, grade: '', accountUserId: null, createdAt: 0 },
    ),
  };
  /** 被测控制器 */
  const controller = new CaptureController(
    captureSrv as unknown as CaptureService,
    studentSrv as unknown as StudentService,
  );
  return { controller, captureSrv, studentSrv };
}

describe('上传采集图片', () => {
  it('学生ID来自 Key（不是请求体），文件与表单文本原样交给服务', async () => {
    const { controller, captureSrv } = controllerOf();
    /** 上传文件 */
    const file = { buffer: Buffer.from('x'), size: 1 };
    /** 表单文本 */
    const values = { note: '符号搞错了' };

    await controller.upload(file, values, 1, 88);

    expect(captureSrv.upload).toHaveBeenCalledWith(file, values, 1, 88);
  });
});

describe('采集自检接口', () => {
  it('返回学生姓名与本次 Key 的 scope', async () => {
    const { controller } = controllerOf();
    await expect(controller.ping(1, [SCOPE_WQ_WRITE])).resolves.toEqual({
      ok: true,
      studentId: 1,
      studentName: '戚泽然',
      scopes: [SCOPE_WQ_WRITE],
    });
  });

  it('学生档案已不存在时仍返回 ok，只是姓名为空（连通性本身是通的）', async () => {
    const { controller } = controllerOf(null);
    await expect(controller.ping(1, [SCOPE_WQ_WRITE])).resolves.toMatchObject({
      ok: true,
      studentId: 1,
      studentName: '',
    });
  });
});
