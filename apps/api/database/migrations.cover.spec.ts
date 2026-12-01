// 外部依赖
import fs from 'node:fs';
import path from 'node:path';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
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

/** 从 `(` 起按括号配平截取列定义段 */
function bodyOf(source: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    else if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return '';
}

/** 按顶层逗号切分列定义 */
function splitTop(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

/** 迁移建出的「表 → 列名集合」（含后续 `ALTER TABLE ... ADD` 补的列） */
function migratedColumns(): Map<string, Set<string>> {
  const sources = migrationSources();
  /** 表名 -> 列名 */
  const result = new Map<string, Set<string>>();
  for (const source of sources) {
    for (const match of source.matchAll(
      /CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"? /g,
    )) {
      /** 列定义段 */
      const body = bodyOf(source, match.index + match[0].length);
      /** 该表的列 */
      const columns = new Set<string>();
      for (const part of splitTop(body)) {
        const text = part.trim();
        if (!text || /^CONSTRAINT\b/i.test(text)) continue;
        /** 列名 */
        const name = /^"?(\w+)"?/.exec(text)?.[1];
        if (name) columns.add(name);
      }
      result.set(match[1], columns);
    }
    for (const match of source.matchAll(
      /ALTER TABLE "?(\w+)"? ADD "?(\w+)"?/g,
    )) {
      if (!result.has(match[1])) result.set(match[1], new Set());
      result.get(match[1]).add(match[2]);
    }
  }
  return result;
}

/**
 * 实体元数据的「表 → 列名」（不连库地构建，继承列与嵌入列一并展开）
 *
 * 注：`DataSource.buildMetadatas()` 只跑元数据装配、不建连接，
 * 所以这条断言在无 PG 的 CI 上也能跑。
 */
async function entityColumns(): Promise<Map<string, Set<string>>> {
  const source = new DataSource({ type: 'postgres', entities: ENTITIES });
  await (
    source as unknown as { buildMetadatas: () => Promise<void> }
  ).buildMetadatas();
  return new Map(
    source.entityMetadatas.map((meta) => [
      meta.tableName,
      new Set(meta.columns.map((column) => column.databaseName)),
    ]),
  );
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

  it('实体的每一列都有迁移负责建（加列忘了写迁移 = 新库缺列）', async () => {
    // 注：只断言「实体列 ⊆ 迁移列」这一个方向 —— 反向的差异里混着类型/可空性/默认值，
    // 那些只能靠「空库 run 一次再 diff 结构」验证（方案 §8 的第一条风险），不该由文本解析来判。
    /** 迁移列 */
    const migrated = migratedColumns();
    /** 实体列 */
    const declared = await entityColumns();
    expect(declared.size).toBeGreaterThan(0);
    for (const [table, columns] of declared) {
      /** 迁移里该表的列 */
      const built = migrated.get(table) ?? new Set<string>();
      /** 漏掉的列 */
      const missing = [...columns].filter((column) => !built.has(column));
      expect(missing, `${table} 缺列：${missing.join(', ')}`).toEqual([]);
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
