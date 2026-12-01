// 外部依赖
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  StudentBaseEntity,
  StudentEntity,
  StudentLogEntity,
} from './student.entity.js';

/** 元数据存储 */
const storage = getMetadataArgsStorage();

describe('StudentEntity', () => {
  it('档案表与日志表都用 teach_ 前缀', () => {
    expect(
      storage.tables.find((item) => item.target === StudentEntity)?.name,
    ).toBe('teach_students');
    expect(
      storage.tables.find((item) => item.target === StudentLogEntity)?.name,
    ).toBe('teach_students_logs');
  });

  it('account_user_id 可空 —— 低龄学生由家长代管，没有登录账号', () => {
    // 注：列声明在抽象的 StudentBaseEntity 上，所以 target 是基类而不是 StudentEntity
    const column = storage.columns.find(
      (item) =>
        item.target === StudentBaseEntity && item.propertyName === 'accountUserId',
    );
    expect(column?.options.nullable).toBe(true);
    expect(column?.options.default).toBeNull();
  });

  it('account_user_id 是部分唯一索引（一个账号只能绑一份档案，空值不受限）', () => {
    const index = storage.indices.find(
      (item) => item.name === 'uniq_teach_students_account_user',
    );
    expect(index?.columns).toEqual(['accountUserId']);
    expect(index?.unique).toBe(true);
    expect(index?.where).toBe('"account_user_id" IS NOT NULL');
  });

  it('created_by_user_id 只作溯源，默认 0（不代表归属）', () => {
    const column = storage.columns.find(
      (item) =>
        item.target === StudentBaseEntity &&
        item.propertyName === 'createdByUserId',
    );
    expect(column?.options.default).toBe(0);
  });

  it('日志表主键是 text —— 日志表统一用文本存业务主键', () => {
    const column = storage.columns.find(
      (item) => item.target === StudentLogEntity && item.propertyName === 'id',
    );
    expect(column?.options.type).toBe('text');
  });

  it('两个实体都可直接实例化（服务里按 `new` 之外的路径取值，构造不能有副作用）', () => {
    expect(new StudentEntity()).toBeInstanceOf(StudentBaseEntity);
    expect(new StudentLogEntity()).toBeInstanceOf(StudentBaseEntity);
  });
});
