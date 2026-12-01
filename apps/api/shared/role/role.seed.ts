// 外部依赖
import type { Repository } from 'typeorm';
// 内部依赖
import { BUILTIN_ROLES } from './role.constant.js';
import type { RoleEntity } from './role.entity.js';

/**
 * 写入内置角色（admin / parent / student）
 *
 * 注 1：用 `orIgnore()` 而不是 upsert —— 管理员可能改过角色的名称与说明，
 * 每次启动都覆盖回去是把用户的编辑当垃圾。
 * 注 2：挂在**应用启动**（`RoleService.onApplicationBootstrap`）而不是初始化事务里。
 * 角色是"字典"：被误删后重启应能自愈。实测（2026-11-27）只挂在初始化路径上时，
 * 启动只补了 admin，parent / student 要等初始化才出现 —— 两个写入点 = 两份真相。
 *
 * @param roleRepository 角色存储器
 * @param at 操作时间（毫秒）
 */
export async function seedRoles(
  roleRepository: Repository<RoleEntity>,
  at: number,
): Promise<void> {
  await roleRepository
    .createQueryBuilder()
    .insert()
    .values(
      BUILTIN_ROLES.map((role) => ({
        id: role.id,
        name: role.name,
        description: role.description,
        sort: role.sort,
        status: true,
        create: { userId: 0, at },
        update: { userId: 0, operate: 'setup', operateId: 0, reqId: 0, at },
      })),
    )
    .orIgnore()
    .execute();
}
