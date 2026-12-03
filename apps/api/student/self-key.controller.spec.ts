// 外部依赖
import { afterEach, describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { ApiKeyService } from '@shared';
import { SelfKeyController } from './self-key.controller.js';
import type { StudentService } from './student.service.js';

/** 测试前的对外地址，注：用例会改写环境变量，结束后恢复 */
const originalBase = process.env.PUBLIC_API_BASE;

/**
 * 组装被测控制器
 *
 * @returns 被测控制器与两个服务替身
 */
function controllerOf() {
  /** Key 服务替身 */
  const apiKeySrv = {
    issueSelf: vi.fn(async () => ({
      id: 9,
      studentId: 3,
      key: 'wqk_abc',
      keyPrefix: 'wqk_abc',
      name: '我的电脑',
      scopes: ['wq:write'],
      expiresAt: 1,
      revokedAt: 0,
      lastUsedAt: 0,
      createdAt: 1,
    })),
    list: vi.fn(async () => []),
    revoke: vi.fn(async () => ({ ok: true })),
  };
  /** 学生服务替身 */
  const studentSrv = {
    ownStudentIdOf: vi.fn(async () => 3),
  };
  return {
    controller: new SelfKeyController(
      apiKeySrv as unknown as ApiKeyService,
      studentSrv as unknown as StudentService,
    ),
    apiKeySrv,
    studentSrv,
  };
}

afterEach(() => {
  if (originalBase === undefined) {
    delete process.env.PUBLIC_API_BASE;
    return;
  }
  process.env.PUBLIC_API_BASE = originalBase;
});

describe('学生自助签发', () => {
  it('学生ID取自登录账号的档案，不来自请求体', async () => {
    const { controller, apiKeySrv, studentSrv } = controllerOf();

    await controller.issue(5, { name: '我的电脑' }, 88);

    expect(studentSrv.ownStudentIdOf).toHaveBeenCalledWith(5);
    expect(apiKeySrv.issueSelf).toHaveBeenCalledWith(
      3,
      { name: '我的电脑' },
      5,
      88,
    );
  });

  it('响应附带可直接落盘的 capture.env 内容', async () => {
    process.env.PUBLIC_API_BASE = 'https://api.example.com/';
    const { controller } = controllerOf();

    const result = (await controller.issue(5, {}, 88)) as { config: string };

    expect(result.config).toBe(
      'TEACH_API_BASE=https://api.example.com\nTEACH_API_KEY=wqk_abc\n',
    );
  });

  it('地址未配置时第一行留空，不伪造默认值', async () => {
    delete process.env.PUBLIC_API_BASE;
    const { controller } = controllerOf();

    const result = (await controller.issue(5, {}, 88)) as { config: string };

    expect(result.config).toBe('TEACH_API_BASE=\nTEACH_API_KEY=wqk_abc\n');
  });
});

describe('列表与撤销', () => {
  it('列表只看自己的 Key', async () => {
    const { controller, apiKeySrv } = controllerOf();

    await controller.list(5);

    expect(apiKeySrv.list).toHaveBeenCalledWith(3);
  });

  it('撤销时带自己的学生ID —— 防止撤销别人名下的 Key', async () => {
    const { controller, apiKeySrv } = controllerOf();

    await controller.revoke(5, 12, 88);

    expect(apiKeySrv.revoke).toHaveBeenCalledWith(3, 12, 5, 88);
  });
});
