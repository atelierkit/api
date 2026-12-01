// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  MASTERY_SOURCE_ADMIN,
  MASTERY_SOURCE_PARENT,
  MASTERY_SOURCE_STUDENT,
} from '../wrong-question/wrong-question.constant.js';
import { masterySourceOf } from './review.mastery.js';

describe('masterySourceOf', () => {
  it('管理员记为 admin', () => {
    expect(masterySourceOf(['admin'])).toBe(MASTERY_SOURCE_ADMIN);
  });

  it('管理员同时具备学生角色时仍按管理员记', () => {
    // 注：与 scopeOf() 的判定一致 —— 先判管理员，否则管理员会被自己的学生身份限制
    expect(masterySourceOf(['student', 'admin'])).toBe(MASTERY_SOURCE_ADMIN);
  });

  it('学生记为 student（自评）', () => {
    expect(masterySourceOf(['student'])).toBe(MASTERY_SOURCE_STUDENT);
  });

  it('家长记为 parent', () => {
    expect(masterySourceOf(['parent'])).toBe(MASTERY_SOURCE_PARENT);
  });

  it('角色缺失时按家长处理，不落空来源', () => {
    expect(masterySourceOf([])).toBe(MASTERY_SOURCE_PARENT);
  });
});
