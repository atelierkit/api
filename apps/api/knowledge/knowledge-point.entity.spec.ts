// 外部依赖
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { KnowledgePointEntity } from './knowledge-point.entity.js';

/** 元数据存储 */
const storage = getMetadataArgsStorage();

describe('KnowledgePointEntity', () => {
  it('表名带 teach_ 前缀', () => {
    const table = storage.tables.find(
      (item) => item.target === KnowledgePointEntity,
    );

    expect(table?.name).toBe('teach_knowledge_points');
  });

  it('主键是文本编码而不是自增ID（题目 node_ids 里存的就是它）', () => {
    const column = storage.columns.find(
      (item) =>
        item.target === KnowledgePointEntity && item.propertyName === 'id',
    );

    expect(column?.options.type).toBe('text');
    expect(column?.options.primary).toBe(true);
    // 注：PrimaryColumn 不会带 `generated`，带上就说明被误写成了自增列
    expect(column?.options.generated).toBeUndefined();
  });

  it('同科同名唯一（不同学科可以重名）', () => {
    const index = storage.indices.find(
      (item) => item.name === 'uniq_teach_knowledge_points_name',
    );

    expect(index?.columns).toEqual(['subject', 'name']);
    expect(index?.unique).toBe(true);
  });

  it('别名是可空默认空数组的 text[]（页眉标题映射用）', () => {
    const column = storage.columns.find(
      (item) =>
        item.target === KnowledgePointEntity && item.propertyName === 'aliases',
    );

    expect(column?.options.type).toBe('text');
    expect(column?.options.array).toBe(true);
    expect(column?.options.default).toEqual([]);
  });

  it('停用靠 status，不靠删行', () => {
    const column = storage.columns.find(
      (item) =>
        item.target === KnowledgePointEntity && item.propertyName === 'status',
    );

    expect(column?.options.type).toBe('bool');
    expect(column?.options.default).toBe(true);
  });
});
