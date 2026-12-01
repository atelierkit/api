import { describe, expect, it } from 'vitest';

import {
  DEFAULT_STUDENT_NAME,
  EMPTY_STATE,
  FAMILY_ACCOUNTS,
  isEmptyPlan,
  parseSeedPasswords,
  planFamilySeed,
  sameRoles,
  studentSeedOf,
  type SeedState,
} from './family.seed.js';

/**
 * 造一份「空库」现状
 *
 * @param patch 覆盖字段
 * @returns 现状
 */
function stateOf(patch: Partial<SeedState> = {}): SeedState {
  return { ...EMPTY_STATE, ...patch };
}

/**
 * 造一份「已全部就位」的现状（重复执行的场景）
 *
 * @returns 现状
 */
function seededState(): SeedState {
  return stateOf({
    users: FAMILY_ACCOUNTS.map((account) => ({
      username: account.username,
      roles: account.roles,
    })),
    roleIds: ['admin', 'parent', 'student'],
    studentCount: 1,
    relationCount: 1,
  });
}

/**
 * 造一组合规密码
 *
 * @returns 环境变量
 */
function passwordEnv(): NodeJS.ProcessEnv {
  return {
    SEED_PASSWORD_ADMIN: 'admin-pass-1',
    SEED_PASSWORD_PARENT: 'parent-pass-1',
    SEED_PASSWORD_STUDENT: 'student-pass-1',
  };
}

describe('parseSeedPasswords', () => {
  it('三个密码齐全时按用户名返回', () => {
    expect(parseSeedPasswords(passwordEnv())).toEqual({
      marbleqi: 'admin-pass-1',
      wife: 'parent-pass-1',
      son: 'student-pass-1',
    });
  });

  it('缺一个密码就报错，并在信息里点名是哪个环境变量', () => {
    /** 少一个家庭成员的密码 */
    const env = passwordEnv();
    delete env.SEED_PASSWORD_PARENT;

    expect(() => parseSeedPasswords(env)).toThrow(/SEED_PASSWORD_PARENT/);
  });

  it('一次列出所有缺失项，不让人来回试三遍', () => {
    expect(() => parseSeedPasswords({})).toThrow(/SEED_PASSWORD_ADMIN[\s\S]*SEED_PASSWORD_PARENT[\s\S]*SEED_PASSWORD_STUDENT/);
  });

  it('空串按未设置处理（导出空变量不该被当成密码）', () => {
    expect(() => parseSeedPasswords({ ...passwordEnv(), SEED_PASSWORD_ADMIN: '' })).toThrow(
      /SEED_PASSWORD_ADMIN/,
    );
  });

  it('长度越界同样拒绝：过短与过长', () => {
    expect(() => parseSeedPasswords({ ...passwordEnv(), SEED_PASSWORD_ADMIN: '1234567' })).toThrow(
      /长度需在/,
    );
    expect(() =>
      parseSeedPasswords({ ...passwordEnv(), SEED_PASSWORD_STUDENT: 'x'.repeat(65) }),
    ).toThrow(/长度需在/);
  });

  it('边界值 8 与 64 位是可用的', () => {
    expect(() =>
      parseSeedPasswords({
        ...passwordEnv(),
        SEED_PASSWORD_ADMIN: 'x'.repeat(8),
        SEED_PASSWORD_STUDENT: 'y'.repeat(64),
      }),
    ).not.toThrow();
  });
});

describe('studentSeedOf', () => {
  it('没给就用默认姓名、年级为空', () => {
    expect(studentSeedOf({})).toEqual({ name: DEFAULT_STUDENT_NAME, grade: '' });
  });

  it('给了就用给的，并去掉首尾空格', () => {
    expect(studentSeedOf({ SEED_STUDENT_NAME: '  小明 ', SEED_STUDENT_GRADE: ' 八年级 ' })).toEqual({
      name: '小明',
      grade: '八年级',
    });
  });

  it('只填空格视为没填', () => {
    expect(studentSeedOf({ SEED_STUDENT_NAME: '   ' }).name).toBe(DEFAULT_STUDENT_NAME);
  });
});

describe('sameRoles', () => {
  it('顺序不同也算一致（text[] 的返回顺序不保证）', () => {
    expect(sameRoles(['parent', 'admin'], ['admin', 'parent'])).toBe(true);
  });

  it('长度或内容不同都不一致', () => {
    expect(sameRoles(['admin'], ['admin', 'parent'])).toBe(false);
    expect(sameRoles(['admin'], ['parent'])).toBe(false);
    expect(sameRoles([], ['admin'])).toBe(false);
  });

  it('不改入参', () => {
    /** 原数组 */
    const roles = ['parent', 'admin'];
    sameRoles(roles, ['admin', 'parent']);
    expect(roles).toEqual(['parent', 'admin']);
  });
});

describe('planFamilySeed', () => {
  it('空库：三个账号、三个角色、一份档案、一条关系', () => {
    /** 计划 */
    const plan = planFamilySeed(stateOf());

    expect(plan.createUsers.map((account) => account.username)).toEqual([
      'marbleqi',
      'wife',
      'son',
    ]);
    expect(plan.createRoles.map((role) => role.id)).toEqual(['admin', 'parent', 'student']);
    expect(plan.refreshUserRoles).toEqual([]);
    expect(plan.createStudent).toBe(true);
    expect(plan.createRelation).toBe(true);
    expect(isEmptyPlan(plan)).toBe(false);
  });

  it('重复执行：无事可做（幂等的判据）', () => {
    expect(isEmptyPlan(planFamilySeed(seededState()))).toBe(true);
  });

  it('角色表已有一行时只补缺的（生产现状：只有 admin）', () => {
    /** 计划 */
    const plan = planFamilySeed(stateOf({ roleIds: ['admin'] }));

    expect(plan.createRoles.map((role) => role.id)).toEqual(['parent', 'student']);
  });

  it('已有账号不重建，只在其角色被改坏时重置', () => {
    /** 计划：wife 的角色被改成了 admin */
    const plan = planFamilySeed(
      stateOf({
        users: [
          { username: 'marbleqi', roles: ['admin'] },
          { username: 'wife', roles: ['admin'] },
        ],
      }),
    );

    expect(plan.createUsers.map((account) => account.username)).toEqual(['son']);
    expect(plan.refreshUserRoles.map((account) => account.username)).toEqual(['wife']);
  });

  it('库里有家庭之外的账号就中止（避免把别人的环境当成自己的）', () => {
    expect(() =>
      planFamilySeed(
        stateOf({
          users: [
            { username: 'marbleqi', roles: ['admin'] },
            { username: 'guest', roles: ['admin'] },
          ],
        }),
      ),
    ).toThrow(/guest/);
  });

  it('已有多份学生档案就中止（关系不知道挂给谁）', () => {
    expect(() => planFamilySeed(stateOf({ studentCount: 2 }))).toThrow(/2 份学生档案/);
  });

  it('档案已有、关系已有时不重复建', () => {
    /** 计划 */
    const plan = planFamilySeed(stateOf({ studentCount: 1, relationCount: 1 }));

    expect(plan.createStudent).toBe(false);
    expect(plan.createRelation).toBe(false);
  });

  it('角色缺失时即使其它都就位也不算「无事可做」（生产第二次跑的场景）', () => {
    /** 计划：只有 admin 角色 */
    const plan = planFamilySeed({ ...seededState(), roleIds: ['admin'] });

    expect(isEmptyPlan(plan)).toBe(false);
  });
});
