// 外部依赖
import fs from 'node:fs';
import path from 'node:path';
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { ENTITIES, UNREGISTERED_ENTITIES } from './entities.js';

/** 应用源码根目录（vitest 的 root 是仓库根） */
const SOURCE_ROOT = path.resolve('apps/api');

/** 递归列出某个目录下的全部文件 */
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(dir, item.name);
    return item.isDirectory() ? walk(full) : [full];
  });
}

/** 从磁盘上所有 `*.entity.ts` 里读出 `@Entity('表名')` 声明的表名 */
function declaredTables(): string[] {
  const names: string[] = [];
  for (const file of walk(SOURCE_ROOT)) {
    if (!file.replaceAll('\\', '/').endsWith('.entity.ts')) {
      continue;
    }
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/@Entity\(\s*'([^']+)'\s*\)/g)) {
      names.push(match[1]);
    }
  }
  return names;
}

/** 已登记进 TypeORM 元数据的表名（只统计 ENTITIES 里的类） */
function registeredTables(): string[] {
  const targets: Function[] = [...ENTITIES];
  return getMetadataArgsStorage()
    .tables.filter((item) => targets.includes(item.target as Function))
    .map((item) => item.name);
}

describe('建库实体清单', () => {
  it('磁盘上每个 @Entity 都被登记，没有漏网之鱼', () => {
    // 注：这条是本次补迁移的核心防线 —— 只加了实体文件却忘了登记，
    // 同步模式下毫无症状（表早就在了），迁移建的新库却会缺表。
    const expected = declaredTables()
      .filter((name) => !UNREGISTERED_ENTITIES.includes(name))
      .sort();
    expect(registeredTables().sort()).toEqual(expected);
  });

  it('不登记的实体只有明确列出的那几个', () => {
    // 注：teach_students_logs 只有实体声明、没有写入方，从未在任何库建过表。
    // 新增豁免必须同时在这一行与 entities.ts 的注释里说明理由。
    expect(UNREGISTERED_ENTITIES).toEqual(['teach_students_logs']);
    expect(declaredTables()).toEqual(
      expect.arrayContaining(UNREGISTERED_ENTITIES),
    );
  });

  it('清单里没有重复实体，也没有非实体混进来', () => {
    expect(new Set(registeredTables()).size).toBe(ENTITIES.length);
    expect(registeredTables()).toHaveLength(ENTITIES.length);
  });

  it('五张业务表都在清单里（图片 / 题目 / Key / 学生 / 家长关联）', () => {
    expect(registeredTables().sort()).toEqual(
      expect.arrayContaining([
        'api_keys',
        'teach_capture_images',
        'teach_student_relations',
        'teach_students',
        'teach_wrong_questions',
      ]),
    );
  });
});
