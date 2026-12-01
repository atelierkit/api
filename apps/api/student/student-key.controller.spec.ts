// 外部依赖
import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { ApiKeyService, SCOPE_WQ_WRITE } from '@shared';
import { StudentKeyController } from './student-key.controller.js';
import { StudentService } from './student.service.js';

/**
 * 组装被测控制器
 *
 * @param exists 学生是否存在
 * @returns 被测控制器与两个服务替身
 */
function controllerOf(exists = true) {
  /** Key 服务替身 */
  const apiKeySrv = {
    issue: vi.fn(async (studentId: number) => ({
      id: 9,
      studentId,
      key: 'wqk_abc',
      keyPrefix: 'wqk_abc',
      name: '',
      scopes: [SCOPE_WQ_WRITE],
      expiresAt: 0,
      revokedAt: 0,
      lastUsedAt: 0,
      createdAt: 1,
    })),
    list: vi.fn(async (_studentId: number) => []),
    revoke: vi.fn(async () => ({ ok: true as const })),
  };
  /** 学生服务替身 */
  const studentSrv = {
    showById: vi.fn(async (id: number) =>
      exists
        ? { id, name: '戚泽然', grade: '', accountUserId: null, createdAt: 0 }
        : null,
    ),
  };
  /** 被测控制器 */
  const controller = new StudentKeyController(
    apiKeySrv as unknown as ApiKeyService,
    studentSrv as unknown as StudentService,
  );
  return { controller, apiKeySrv, studentSrv };
}

describe('管理员签发 Key', () => {
  it('学生存在时把签发参数原样交给 Key 服务', async () => {
    const { controller, apiKeySrv } = controllerOf();
    const values = { name: '戚泽然的手机' };

    const issued = await controller.issue(1, 1, values, 88);

    expect(apiKeySrv.issue).toHaveBeenCalledWith(1, values, 1, 88);
    expect(issued.key).toBe('wqk_abc');
  });

  it('学生不存在时 404，且不落库（避免留下孤儿 Key）', async () => {
    const { controller, apiKeySrv } = controllerOf(false);

    await expect(controller.issue(1, 404, {}, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(apiKeySrv.issue).not.toHaveBeenCalled();
  });

  it('列表与撤销都带学生ID，防止跨学生操作', async () => {
    const { controller, apiKeySrv } = controllerOf();

    await controller.list(3);
    await controller.revoke(1, 3, 7, 88);

    expect(apiKeySrv.list).toHaveBeenCalledWith(3);
    expect(apiKeySrv.revoke).toHaveBeenCalledWith(3, 7, 1, 88);
  });
});
