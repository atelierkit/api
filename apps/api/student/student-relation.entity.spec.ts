// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import { StudentRelationEntity } from './student-relation.entity.js';

describe('StudentRelationEntity', () => {
  it('确认 / 解除时间在加载时从字符串转成数字', () => {
    // 注：`bigint` 经 pg 驱动返回字符串。不转换的话接口里 `confirmedAt` 是 "1795…"，
    // 而同一份 JSON 的其它时间戳都是数字，前端做差值会静默算出错误结果（2026-11-27 联调暴露）
    const relation = new StudentRelationEntity();
    relation.confirmedAt = '1795782030833' as unknown as number;
    relation.revokedAt = '1795782030834' as unknown as number;

    relation.loadNumbers();

    expect(relation.confirmedAt).toBe(1795782030833);
    expect(relation.revokedAt).toBe(1795782030834);
  });

  it('未解除时保持 0', () => {
    const relation = new StudentRelationEntity();

    relation.loadNumbers();

    expect([relation.confirmedAt, relation.revokedAt]).toEqual([0, 0]);
  });
});
