// 外部依赖
import { Logger } from '@nestjs/common';
import { Repository } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
// 内部依赖
import { OperateService } from '../operate/operate.service.js';
import { QueueService } from '../queue/queue.service.js';
import { RoleEntity, RoleLogEntity } from './role.entity.js';
import { RoleService } from './role.service.js';

/**
 * 组装被测服务
 *
 * @returns 被测服务与全部替身
 */
function serviceOf() {
  /** 操作序号服务替身 */
  const operateSrv = { create: vi.fn(async (..._args: unknown[]) => 7) };
  /** 队列服务替身 */
  const queueSrv = {
    addTask: vi.fn((_task: () => Promise<unknown>) => undefined),
  };
  /** 角色存储器替身 */
  const roleQuery = {
    insert: vi.fn(() => roleQuery),
    values: vi.fn(() => roleQuery),
    orIgnore: vi.fn(() => roleQuery),
    execute: vi.fn(async () => ({})),
  };
  const repository = {
    existsBy: vi.fn(async (_where: unknown) => false),
    insert: vi.fn(async (_value: unknown) => ({ identifiers: [1] })),
    save: vi.fn(async (_values: unknown) => []),
    createQueryBuilder: vi.fn(() => roleQuery),
    metadata: { tableName: 'roles', columns: [] as unknown[] },
  };
  /** 角色日志存储器替身 */
  const logRepository = {
    findBy: vi.fn(async (_where: unknown) => [] as unknown[]),
    query: vi.fn(async (_sql: string, _params: unknown[]) => [] as unknown[]),
    metadata: { tableName: 'roles_logs', columns: [] as unknown[] },
  };
  /** 被测服务 */
  const service = new RoleService(
    operateSrv as unknown as OperateService,
    queueSrv as unknown as QueueService,
    repository as unknown as Repository<RoleEntity>,
    logRepository as unknown as Repository<RoleLogEntity>,
  );
  return { service, operateSrv, queueSrv, repository, roleQuery };
}

describe('RoleService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('onApplicationBootstrap', () => {
    it('启动时一次性补齐三个内置角色（缺任何一个都会让对应身份无人可用）', async () => {
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      /** 被测服务与替身 */
      const { service, roleQuery } = serviceOf();

      await service.onApplicationBootstrap();

      /** 写入的角色行 */
      const rows = roleQuery.values.mock.calls[0][0] as {
        id: string;
        name: string;
        status: boolean;
      }[];
      expect(rows.map((row) => row.id)).toEqual(['admin', 'parent', 'student']);
      expect(rows[0].name).toBe('管理员');
      expect(rows[0].status).toBe(true);
    });

    it('用 orIgnore 写入，重复启动不会覆盖管理员改过的名称与说明', async () => {
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      /** 被测服务与替身 */
      const { service, roleQuery } = serviceOf();

      await service.onApplicationBootstrap();

      // 注：这是"角色字典可自愈且不伤害人工编辑"的实现机制，用 upsert 就会覆盖
      expect(roleQuery.orIgnore).toHaveBeenCalledTimes(1);
      expect(roleQuery.execute).toHaveBeenCalledTimes(1);
    });

    it('初始化失败只记日志，不影响服务启动', async () => {
      /** 错误日志桩 */
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      /** 被测服务与替身 */
      const { service, roleQuery } = serviceOf();
      roleQuery.execute.mockRejectedValue(new Error('数据库不可用'));

      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(log).toHaveBeenCalled();
    });
  });

  describe('sort', () => {
    it('按入参顺序批量落库，并写入统一的更新元信息', async () => {
      /** 被测服务与替身 */
      const { service, repository, operateSrv } = serviceOf();
      expect(
        await service.sort(
          [
            { id: 'admin', sort: 2 },
            { id: 'viewer', sort: 1 },
          ],
          3,
          88,
        ),
      ).toEqual({ length: 2 });
      expect(operateSrv.create).toHaveBeenCalledWith('role', 'sort', 3);
      /** 落库数据 */
      const values = repository.save.mock.calls[0][0] as Array<
        Record<string, unknown>
      >;
      expect(values).toHaveLength(2);
      expect(values[1].id).toBe('viewer');
      /** 更新信息 */
      const update = values[0].update as Record<string, unknown>;
      expect(update.operate).toBe('sort');
      expect(update.operateId).toBe(7);
      expect(update.reqId).toBe(88);
    });
  });
});
