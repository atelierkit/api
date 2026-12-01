// 外部依赖
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { ApiKeyEntity } from './api-key.entity.js';

/** 元数据存储 */
const storage = getMetadataArgsStorage();

describe('ApiKeyEntity', () => {
  it('表名不带 teach_ 前缀（系统表与 api 现有表合一）', () => {
    const table = storage.tables.find((item) => item.target === ApiKeyEntity);
    expect(table?.name).toBe('api_keys');
  });

  it('key_hash 唯一，防止同一把 Key 被登记两次', () => {
    const index = storage.indices.find((item) => item.name === 'uniq_api_keys_hash');
    expect(index?.unique).toBe(true);
  });

  it('student_id 有独立索引（鉴权时按 Key 反查学生）', () => {
    const index = storage.indices.find(
      (item) => item.name === 'idx_api_keys_student',
    );
    expect(index?.columns).toEqual(['studentId']);
  });

  it('默认 scope 只有写，不给读 —— 拿 Key 不能批量导出全部错题', () => {
    const column = storage.columns.find(
      (item) => item.target === ApiKeyEntity && item.propertyName === 'scopes',
    );
    expect(column?.options.default).toEqual(['wq:write']);
  });

  it('三个 bigint 时间戳在加载时转成数字', () => {
    const key = new ApiKeyEntity();
    key.expiresAt = '1700000000001' as unknown as number;
    key.revokedAt = '1700000000002' as unknown as number;
    key.lastUsedAt = '1700000000003' as unknown as number;
    key.loadNumbers();
    expect([key.expiresAt, key.revokedAt, key.lastUsedAt]).toEqual([
      1700000000001, 1700000000002, 1700000000003,
    ]);
  });
});
