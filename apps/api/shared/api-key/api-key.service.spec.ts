// 外部依赖
import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { beforeAll, describe, expect, it, vi } from 'vitest';
// 内部依赖
import { SCOPE_WQ_WRITE, SELF_KEY_TTL_MS } from './api-key.constant.js';
import { ApiKeyEntity } from './api-key.entity.js';
import { ApiKeyService } from './api-key.service.js';
import { hashKey } from './api-key.util.js';

/**
 * 造一条 Key 记录
 *
 * @param partial 覆盖字段
 * @returns Key 实体
 */
function recordOf(partial: Partial<ApiKeyEntity> = {}): ApiKeyEntity {
  return {
    id: 7,
    studentId: 1,
    keyHash: hashKey('wqk_abc'),
    keyPrefix: 'wqk_abc',
    name: '戚泽然的手机',
    scopes: [SCOPE_WQ_WRITE],
    expiresAt: 0,
    revokedAt: 0,
    lastUsedAt: 0,
    create: { userId: 1, at: 1000 },
    update: { userId: 1, operate: 'create', operateId: 0, reqId: 0, at: 1000 },
    ...partial,
  } as ApiKeyEntity;
}

/**
 * 组装被测服务
 *
 * @param options 存储器返回的数据
 * @returns 被测服务与仓储替身
 */
function serviceOf(options: { record?: ApiKeyEntity | null; rows?: ApiKeyEntity[] } = {}) {
  /** Key 仓储替身 */
  const keyRepository = {
    findOne: vi.fn(async (_arg: unknown) => options.record ?? null),
    find: vi.fn(async (arg: { where?: { revokedAt?: number } }) => {
      const rows = options.rows ?? [];
      // 注：只模拟本文件用到的 `revokedAt` 条件，其余按"全量返回"
      const revokedAt = arg?.where?.revokedAt;
      return revokedAt === undefined
        ? rows
        : rows.filter((row) => row.revokedAt === revokedAt);
    }),
    insert: vi.fn(async (_value: unknown) => ({ identifiers: [{ id: 9 }] })),
    update: vi.fn(async (_criteria: unknown, _value: unknown) => ({
      affected: 1,
    })),
  };
  /** 被测服务 */
  const service = new ApiKeyService(keyRepository as never);
  return { service, keyRepository };
}

describe('校验 Key', () => {
  it('查不到 → null', async () => {
    const { service } = serviceOf({ record: null });
    await expect(service.verify('wqk_abc')).resolves.toBeNull();
  });

  it('按 sha256 查库，不拿明文去匹配', async () => {
    const { service, keyRepository } = serviceOf({ record: recordOf() });
    await service.verify('wqk_abc');
    /** 查询条件 */
    const arg = keyRepository.findOne.mock.calls[0][0] as {
      where: { keyHash: string };
    };
    expect(arg.where.keyHash).toBe(hashKey('wqk_abc'));
    expect(JSON.stringify(arg.where)).not.toContain('wqk_abc');
  });

  it('已撤销 → null', async () => {
    const { service } = serviceOf({ record: recordOf({ revokedAt: 1700 }) });
    await expect(service.verify('wqk_abc')).resolves.toBeNull();
  });

  it('已过期 → null', async () => {
    const { service } = serviceOf({
      record: recordOf({ expiresAt: Date.now() - 1 }),
    });
    await expect(service.verify('wqk_abc')).resolves.toBeNull();
  });

  it('expiresAt = 0 视为永不过期（最容易写错的分支）', async () => {
    const { service } = serviceOf({ record: recordOf({ expiresAt: 0 }) });
    await expect(service.verify('wqk_abc')).resolves.toMatchObject({
      studentId: 1,
    });
  });

  it('未过期的未来时间照样通过', async () => {
    const { service } = serviceOf({
      record: recordOf({ expiresAt: Date.now() + 60_000 }),
    });
    await expect(service.verify('wqk_abc')).resolves.toMatchObject({ id: 7 });
  });

  it('通过时返回学生ID与 scope，且不带 hash', async () => {
    const { service } = serviceOf({ record: recordOf() });
    const identity = await service.verify('wqk_abc');
    expect(identity).toEqual({
      id: 7,
      studentId: 1,
      scopes: [SCOPE_WQ_WRITE],
      lastUsedAt: 0,
    });
    expect(identity).not.toHaveProperty('keyHash');
  });
});

describe('签发 Key', () => {
  it('返回明文 Key，入库的只有它的 sha256', async () => {
    const { service, keyRepository } = serviceOf();
    const issued = await service.issue(1, { name: '戚泽然的手机' }, 5, 88);
    /** 写入的值 */
    const value = keyRepository.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(value.keyHash).toBe(hashKey(issued.key));
    expect(value.keyPrefix).toBe(issued.key.slice(0, 12));
    expect(JSON.stringify(value)).not.toContain(issued.key);
    expect(issued.id).toBe(9);
  });

  it('名称去首尾空白，缺省为空串；过期时间缺省 0（永不过期）', async () => {
    const { service, keyRepository } = serviceOf();
    await service.issue(1, {}, 5, 88);
    /** 写入的值 */
    const value = keyRepository.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(value.name).toBe('');
    expect(value.expiresAt).toBe(0);
    expect(value.scopes).toEqual([SCOPE_WQ_WRITE]);
  });

  it('签发返回的 scopes 只含写权限 —— 拿 Key 不能批量导出错题', async () => {
    const { service } = serviceOf();
    const issued = await service.issue(1, {}, 5, 88);
    expect(issued.scopes).toEqual([SCOPE_WQ_WRITE]);
  });
});

describe('Key 列表', () => {
  it('返回前缀而不是明文', async () => {
    const { service } = serviceOf({ rows: [recordOf()] });
    const list = await service.list(1);
    expect(list[0]).toMatchObject({ id: 7, keyPrefix: 'wqk_abc' });
    expect(list[0]).not.toHaveProperty('key');
    expect(list[0]).not.toHaveProperty('keyHash');
  });
});

describe('撤销 Key', () => {
  it('不存在 → 404（不区分「别人的 Key」与「不存在」）', async () => {
    const { service } = serviceOf({ record: null });
    await expect(service.revoke(1, 7, 5, 88)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('置 revokedAt，不删行', async () => {
    const { service, keyRepository } = serviceOf({ record: recordOf() });
    await expect(service.revoke(1, 7, 5, 88)).resolves.toEqual({ ok: true });
    /** 更新的字段 */
    const value = keyRepository.update.mock.calls[0][1] as Record<string, unknown>;
    expect(typeof value.revokedAt).toBe('number');
    expect(value.revokedAt).toBeGreaterThan(0);
  });

  it('重复撤销幂等返回成功，不再写库', async () => {
    const { service, keyRepository } = serviceOf({
      record: recordOf({ revokedAt: 1700 }),
    });
    await expect(service.revoke(1, 7, 5, 88)).resolves.toEqual({ ok: true });
    expect(keyRepository.update).not.toHaveBeenCalled();
  });
});

describe('更新最近使用时间', () => {
  beforeAll(() => {
    // touch 失败会记 warn，测试里静音避免刷屏
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('从未用过（lastUsedAt = 0）时立刻写库', async () => {
    const { service, keyRepository } = serviceOf();
    await expect(service.touch(7, 0)).resolves.toBe(true);
    expect(keyRepository.update).toHaveBeenCalledTimes(1);
  });

  it('60 秒内重复调用只写一次', async () => {
    const { service, keyRepository } = serviceOf();
    await service.touch(7, 0);
    // 第二次带上刚写入的时间，模拟同一分钟内的高频请求
    await service.touch(7, Date.now());
    expect(keyRepository.update).toHaveBeenCalledTimes(1);
  });

  it('超过 60 秒后再次写库', async () => {
    const { service, keyRepository } = serviceOf();
    await service.touch(7, Date.now() - 61_000);
    expect(keyRepository.update).toHaveBeenCalledTimes(1);
  });

  it('写库失败不抛出（记不上用量不能把正常请求打成 500）', async () => {
    const { service, keyRepository } = serviceOf();
    keyRepository.update.mockRejectedValue(new Error('连接中断'));
    await expect(service.touch(7, 0)).resolves.toBe(false);
  });
});

describe('学生自助签发', () => {
  it('有效期固定 365 天，scope 仍是 wq:write', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    try {
      const { service, keyRepository } = serviceOf({ rows: [] });

      const issued = await service.issueSelf(1, { name: '我的电脑' }, 1, 88);

      /** 写入列 */
      const inserted = keyRepository.insert.mock.calls[0][0] as unknown as {
        studentId: number;
        name: string;
        scopes: string[];
        expiresAt: number;
      };
      expect(inserted.studentId).toBe(1);
      expect(inserted.name).toBe('我的电脑');
      expect(inserted.scopes).toEqual([SCOPE_WQ_WRITE]);
      expect(inserted.expiresAt).toBe(Date.now() + SELF_KEY_TTL_MS);
      expect(issued.expiresAt).toBe(Date.now() + SELF_KEY_TTL_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it('忽略调用方指定的过期时间 —— 过期策略不由持登录态的学生决定', async () => {
    const { service, keyRepository } = serviceOf({ rows: [] });

    await service.issueSelf(1, { expiresAt: Date.now() + 10 * 365 * 86400000 }, 1, 88);

    /** 写入列 */
    const inserted = keyRepository.insert.mock.calls[0][0] as unknown as {
      expiresAt: number;
    };
    expect(inserted.expiresAt).toBeLessThanOrEqual(Date.now() + SELF_KEY_TTL_MS);
  });

  it('已有 3 把有效 Key → 409，且不写库', async () => {
    const { service, keyRepository } = serviceOf({
      rows: [recordOf({ id: 1 }), recordOf({ id: 2 }), recordOf({ id: 3 })],
    });

    await expect(
      service.issueSelf(1, {}, 1, 88),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(keyRepository.insert).not.toHaveBeenCalled();
  });

  it('已撤销与已过期的 Key 不占名额', async () => {
    const { service, keyRepository } = serviceOf({
      rows: [
        recordOf({ id: 1 }),
        recordOf({ id: 2 }),
        recordOf({ id: 3, revokedAt: 1000 }),
        recordOf({ id: 4, expiresAt: Date.now() - 1000 }),
      ],
    });

    await service.issueSelf(1, {}, 1, 88);

    expect(keyRepository.insert).toHaveBeenCalledTimes(1);
  });
});
