// 外部依赖
import fs from 'node:fs';
import path from 'node:path';
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { ENTITIES } from './entities.js';

/** 迁移目录（vitest 的 root 是仓库根） */
const MIGRATION_DIR = path.resolve('apps/api/database/migrations');

/** 全部迁移源码（不含登记表与用例本身） */
function migrationSources(): string[] {
  return fs
    .readdirSync(MIGRATION_DIR)
    .filter((name) => name.endsWith('.ts'))
    .filter((name) => !name.endsWith('.spec.ts'))
    .filter((name) => name !== 'index.ts')
    .map((name) => fs.readFileSync(path.join(MIGRATION_DIR, name), 'utf8'));
}

/** 迁移里 `CREATE TABLE` 建出的表名 */
function createdTables(): string[] {
  const names: string[] = [];
  for (const source of migrationSources()) {
    for (const match of source.matchAll(
      /CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"?/g,
    )) {
      names.push(match[1]);
    }
  }
  return names;
}

/** 实体清单对应的表名（以 TypeORM 元数据为准，不是猜类名） */
function entityTables(): string[] {
  const storage = getMetadataArgsStorage();
  return storage.tables
    .filter((item) => (ENTITIES as Function[]).includes(item.target as Function))
    .map((item) => item.name);
}

describe('迁移覆盖度', () => {
  it('每个登记实体都有迁移建表（否则新库会缺表，而本地同步模式看不出症状）', () => {
    /** 迁移建出的表 */
    const created = createdTables();
    /** 元数据里的表 */
    const expected = entityTables();
    expect(expected.length).toBeGreaterThan(0);
    for (const table of expected) {
      expect(created, `表 ${table} 没有任何迁移创建`).toContain(table);
    }
  });

  it('不再建带 teach_ 前缀的系统表（合并方案 §4.1：系统表去前缀合一）', () => {
    /** 迁移建出的表 */
    const created = createdTables();
    for (const legacy of [
      'teach_users',
      'teach_users_logs',
      'teach_roles',
      'teach_roles_logs',
      'teach_settings',
      'teach_settings_logs',
      'teach_operates',
      'teach_req_logs',
      'teach_api_keys',
    ]) {
      expect(created, `迁移里仍然在建 ${legacy}`).not.toContain(legacy);
    }
  });

  it('迁移源码里不出现 teach_ 系统表的任何引用（§8 的 grep 验收项）', () => {
    for (const source of migrationSources()) {
      for (const legacy of ['teach_users', 'teach_roles', 'teach_settings']) {
        expect(source.includes(legacy), `迁移里仍有 ${legacy}`).toBe(false);
      }
    }
  });
});
