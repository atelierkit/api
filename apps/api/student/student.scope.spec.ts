// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  canAccessStudent,
  canAdministerStudents,
  isAdmin,
  isStudent,
  resolveStudentScope,
} from './student.scope.js';

describe('学生可见范围', () => {
  it('管理员可见全部', () => {
    const scope = resolveStudentScope({ id: 1, roles: ['admin'] }, null, []);

    expect(scope.all).toBe(true);
    expect(canAccessStudent(scope, 999)).toBe(true);
  });

  it('学生只能看自己', () => {
    const scope = resolveStudentScope({ id: 7, roles: ['student'] }, 42, []);

    expect(scope).toEqual({ all: false, studentIds: [42] });
    expect(canAccessStudent(scope, 42)).toBe(true);
    expect(canAccessStudent(scope, 43)).toBe(false);
  });

  it('学生账号还没绑档案时可见范围为空', () => {
    const scope = resolveStudentScope({ id: 7, roles: ['student'] }, null, []);

    expect(scope).toEqual({ all: false, studentIds: [] });
  });

  it('家长可见名下学生，且去重、按 ID 升序', () => {
    const scope = resolveStudentScope({ id: 2, roles: ['parent'] }, null, [
      { studentId: 9, relation: 'parent' },
      { studentId: 3, relation: 'parent' },
      { studentId: 9, relation: 'parent' },
    ]);

    // 排序是为了让同样的输入永远得到同样的输出（便于断言与将来缓存）
    expect(scope).toEqual({ all: false, studentIds: [3, 9] });
  });

  it('老师关系同样计入（预留类型已生效）', () => {
    const scope = resolveStudentScope({ id: 3, roles: ['parent'] }, null, [
      { studentId: 5, relation: 'teacher' },
    ]);

    expect(scope.studentIds).toEqual([5]);
  });

  it('未知关系类型被忽略', () => {
    const scope = resolveStudentScope({ id: 3, roles: ['parent'] }, null, [
      { studentId: 5, relation: 'guardian' },
    ]);

    expect(scope.studentIds).toEqual([]);
  });

  it('同时具备 admin 与 student 时按管理员处理', () => {
    const user = { id: 1, roles: ['admin', 'student'] };

    expect(isAdmin(user)).toBe(true);
    expect(isStudent(user)).toBe(false);
    expect(resolveStudentScope(user, 42, []).all).toBe(true);
  });

  it('无角色时既不可见也不可建档', () => {
    const user = { id: 9, roles: [] };

    expect(resolveStudentScope(user, null, []).studentIds).toEqual([]);
    expect(canAdministerStudents(user)).toBe(false);
  });

  it('只有管理员与家长能建档', () => {
    expect(canAdministerStudents({ id: 1, roles: ['admin'] })).toBe(true);
    expect(canAdministerStudents({ id: 2, roles: ['parent'] })).toBe(true);
    // 学生不能给学生建档 —— 那是家长与管理员的事
    expect(canAdministerStudents({ id: 3, roles: ['student'] })).toBe(false);
  });
});
