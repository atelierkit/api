// 内部依赖
import { BUILTIN_ROLES } from '../../shared/role/role.constant.js';
import { PASSWORD_MAX, PASSWORD_MIN } from '../../shared/user/user.constant.js';

/**
 * 家庭三账号的种子数据（纯逻辑部分）
 *
 * 为什么把「怎么算」与「怎么写库」拆开：写库的脚本（`scripts/seed-family.mjs`）跑在真实库上，
 * 本地没法给它配一个可用的 PG，所以**判断逻辑必须能单测** —— 这里只做「给定现状算出计划」，
 * 一行 I/O 都没有。脚本负责查现状、照计划写、打印结果。
 *
 * 三条硬约束（对应设计 §4.2 / §4.3）：
 * 1. **幂等**：已有账号不重建、不覆盖密码；重复执行只会补缺的角色 / 档案 / 关系。
 * 2. **不越界**：库里出现家庭之外的账号就中止 —— 说明这不是「只跑过一次的空库」，
 *    继续写下去会把别人的环境当成自己的。
 * 3. **密码不进代码**：只从环境变量读，缺失或长度不合规直接拒绝执行（不生成默认密码）。
 */

/** 一个家庭账号的定义 */
export interface FamilyAccount {
  /** 登录用户名（`users.username`，小写，唯一） */
  username: string;
  /** 昵称 */
  name: string;
  /** 授权角色（写进 `users.roles` 的文本数组） */
  roles: string[];
  /** 密码所在的环境变量名，注：只存名字，值永远不落代码 */
  passwordEnv: string;
  /** 打印给人看的身份说明 */
  label: string;
}

/** 家庭账号清单，注：管理员沿用生产已有账号 `marbleqi`，不会被重建 */
export const FAMILY_ACCOUNTS: FamilyAccount[] = [
  {
    username: 'marbleqi',
    name: '我',
    roles: ['admin'],
    passwordEnv: 'SEED_PASSWORD_ADMIN',
    label: '管理员（我）',
  },
  {
    username: 'wife',
    name: '配偶',
    roles: ['parent'],
    passwordEnv: 'SEED_PASSWORD_PARENT',
    label: '家长（配偶）',
  },
  {
    username: 'son',
    name: '孩子',
    roles: ['student'],
    passwordEnv: 'SEED_PASSWORD_STUDENT',
    label: '学生（孩子）',
  },
];

/** 需要保证存在的角色，注：直接用内置角色表，避免脚本与常量各写一份 */
export const FAMILY_ROLES = BUILTIN_ROLES;

/** 学生档案的默认姓名，注：可用 `SEED_STUDENT_NAME` 覆盖 */
export const DEFAULT_STUDENT_NAME = '孩子';

/** 库里的现状，由脚本查出来后传进来 */
export interface SeedState {
  /** `users` 已有账号（用户名小写 + 当前角色） */
  users: { username: string; roles: string[] }[];
  /** `roles` 已有 id */
  roleIds: string[];
  /** `teach_students` 行数 */
  studentCount: number;
  /** `teach_student_relations` 行数 */
  relationCount: number;
}

/** 空库现状，注：脚本查完库发现什么都没有时用它，单测也拿它当起点 */
export const EMPTY_STATE: SeedState = {
  users: [],
  roleIds: [],
  studentCount: 0,
  relationCount: 0,
};

/** 算出来的执行计划 */
export interface SeedPlan {
  /** 要新建的角色 */
  createRoles: { id: string; name: string; description: string; sort: number }[];
  /** 要新建的账号 */
  createUsers: FamilyAccount[];
  /** 已存在、只重置角色数组的账号（幂等：修好被改坏的角色） */
  refreshUserRoles: FamilyAccount[];
  /** 是否新建学生档案 */
  createStudent: boolean;
  /** 是否新建家长关系 */
  createRelation: boolean;
}

/**
 * 从环境变量取三个密码
 *
 * 注：缺失、空串、长度越界都直接中止并一次列全 —— 逐个报错会让人来回试三遍。
 *
 * @param env 环境变量
 * @returns 用户名 → 明文密码
 * @throws Error 有任一密码缺失或长度不合规
 */
export function parseSeedPasswords(env: NodeJS.ProcessEnv): Record<string, string> {
  /** 收集到的问题 */
  const problems: string[] = [];
  /** 用户名 → 密码 */
  const passwords: Record<string, string> = {};
  for (const account of FAMILY_ACCOUNTS) {
    /** 明文密码，注：只在本函数与写库处出现，不打印 */
    const value = env[account.passwordEnv] ?? '';
    if (value === '') {
      problems.push(`${account.passwordEnv} 未设置（${account.label} 的密码）`);
      continue;
    }
    if (value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) {
      problems.push(
        `${account.passwordEnv} 长度需在 ${PASSWORD_MIN}-${PASSWORD_MAX} 之间（${account.label}）`,
      );
      continue;
    }
    passwords[account.username] = value;
  }
  if (problems.length > 0) {
    throw new Error(`密码配置有误：\n- ${problems.join('\n- ')}`);
  }
  return passwords;
}

/**
 * 学生档案的姓名与年级
 *
 * @param env 环境变量
 * @returns 档案字段
 */
export function studentSeedOf(env: NodeJS.ProcessEnv): { name: string; grade: string } {
  return {
    name: (env.SEED_STUDENT_NAME ?? '').trim() || DEFAULT_STUDENT_NAME,
    grade: (env.SEED_STUDENT_GRADE ?? '').trim(),
  };
}

/**
 * 两组角色是否等价（顺序无关）
 *
 * 注：`users.roles` 是 `text[]`，顺序由数据库返回决定，不能按数组字面比较，
 * 否则「角色没变」会被判成「需要刷新」，`isEmptyPlan` 就永远为 false。
 *
 * @param left 当前角色
 * @param right 期望角色
 * @returns 是否等价
 */
export function sameRoles(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  /** 当前角色的副本，注：不改入参 */
  const rest = [...left];
  for (const role of right) {
    /** 命中的下标 */
    const index = rest.indexOf(role);
    if (index < 0) {
      return false;
    }
    rest.splice(index, 1);
  }
  return rest.length === 0;
}

/**
 * 按库里的现状算出要做什么
 *
 * @param state 库里的现状
 * @returns 执行计划
 * @throws Error 库里有家庭之外的账号，或已有多个学生档案（不知道该把关系挂给谁）
 */
export function planFamilySeed(state: SeedState): SeedPlan {
  /** 家庭账号的用户名 */
  const familyNames = FAMILY_ACCOUNTS.map((account) => account.username);
  /** 库里不属于家庭的账号 */
  const strangers = state.users
    .map((user) => user.username)
    .filter((username) => !familyNames.includes(username));
  if (strangers.length > 0) {
    throw new Error(
      `users 表里已有家庭之外的账号：${strangers.join('、')}\n` +
        '本脚本只在空库或只有家庭账号时执行；确认这些账号可以保留时，请手工建号而不是跑 seed。',
    );
  }
  if (state.studentCount > 1) {
    throw new Error(
      `已有 ${state.studentCount} 份学生档案，无法判断家长关系该挂给哪一个。\n` +
        '请先确认保留哪一份（`teach_students`），再手工处理关联。',
    );
  }

  return {
    createRoles: FAMILY_ROLES.filter((role) => !state.roleIds.includes(role.id)).map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description,
      sort: role.sort,
    })),
    createUsers: FAMILY_ACCOUNTS.filter(
      (account) => !state.users.some((user) => user.username === account.username),
    ),
    refreshUserRoles: FAMILY_ACCOUNTS.filter((account) =>
      state.users.some(
        (user) => user.username === account.username && !sameRoles(user.roles, account.roles),
      ),
    ),
    createStudent: state.studentCount === 0,
    createRelation: state.relationCount === 0,
  };
}

/**
 * 计划是否无事可做（重复执行时应当是 true）
 *
 * @param plan 执行计划
 * @returns 是否全部已就位
 */
export function isEmptyPlan(plan: SeedPlan): boolean {
  return (
    plan.createRoles.length === 0 &&
    plan.createUsers.length === 0 &&
    plan.refreshUserRoles.length === 0 &&
    !plan.createStudent &&
    !plan.createRelation
  );
}
