#!/usr/bin/env node
/**
 * 家庭三账号种子：建号、建角色、建学生档案与家长关系（设计 §4.3）
 *
 * 为什么是脚本而不是「手工 SQL」：三个账号之间互相引用（孩子的 `account_user_id`、
 * 配偶的 `teach_student_relations`），手写 SQL 很容易漏其中一个，症状是「能登录但页面恒空」。
 *
 * 三条安全约束：
 * 1. **密码只从环境变量读**（`SEED_PASSWORD_ADMIN` / `SEED_PASSWORD_PARENT` / `SEED_PASSWORD_STUDENT`），
 *    脚本不生成默认密码、不回显密码。
 * 2. **幂等**：已存在的账号不重建、不改密码，只把它被改坏的角色数组修回来；
 *    角色 / 学生档案 / 家长关系缺哪个补哪个（判断逻辑在 `apps/api/database/seed/family.seed.ts`，有单测）。
 * 3. **不越界**：库里出现家庭之外的账号、或已有多份学生档案时直接中止。
 *
 * 用法：
 * ```
 * # 本机（.env 指向可连的库）
 * SEED_PASSWORD_ADMIN=… SEED_PASSWORD_PARENT=… SEED_PASSWORD_STUDENT=… yarn seed:family
 *
 * # 先看计划不写库
 * yarn seed:family -- --dry-run
 *
 * # 工控机（PG 无宿主端口映射，先开隧道再显式导环境变量）
 * ssh -N -L 127.0.0.1:15432:172.18.0.2:5432 home-server &
 * POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=15432 POSTGRES_DB=atelier \
 *   POSTGRES_USER=atelier POSTGRES_PSW=… \
 *   SEED_PASSWORD_ADMIN=… SEED_PASSWORD_PARENT=… SEED_PASSWORD_STUDENT=… \
 *   node scripts/seed-family.mjs
 * ```
 *
 * ⚠️ 执行边界：本脚本**写生产库**，由仓库所有者自己运行；`--dry-run` 只读不写，可以放心预览。
 *
 * 依赖 `dist/`（`data-source.js` 与 `family.seed.js` 都在包里），`yarn seed:family` 会先 `yarn build`。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 仓库根目录 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 建连接必须有的环境变量，缺一个就无法定位库 */
const REQUIRED_DB_ENV = ['POSTGRES_HOST', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PSW'];
/** 是否只预览不写库 */
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * 把 `.env` 的值补进 `process.env`（已存在的不覆盖）
 *
 * 注：工控机场景要显式导环境变量（`.env` 指向的往往是不可达的开发库），
 * 所以这里只补缺、不覆盖 —— 显式传入的永远优先。
 *
 * @returns 补进去的键名
 */
function loadEnvFallback() {
  /** 补进去的键 */
  const filled = [];
  /** .env 文本 */
  let text;
  try {
    text = readFileSync(join(ROOT, '.env'), 'utf8');
  } catch {
    return filled;
  }
  for (const line of text.split(/\r?\n/)) {
    /** 去掉首尾空白后的整行 */
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    /** 第一个等号的位置 */
    const index = trimmed.indexOf('=');
    if (index <= 0) {
      continue;
    }
    /** 键名 */
    const key = trimmed.slice(0, index).trim();
    /** 值，注：去掉可能的引号 */
    const value = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (!process.env[key] && value !== '') {
      process.env[key] = value;
      filled.push(key);
    }
  }
  return filled;
}

/**
 * 打印一行带缩进的结果
 *
 * @param text 文本
 */
function say(text) {
  console.log(text);
}

/**
 * 查库里的现状（只读）
 *
 * @param manager 事务或数据源的 manager
 * @returns 现状
 */
async function readState(manager) {
  /** 已有账号与角色 */
  const users = await manager.query('select username, roles from users order by id');
  /** 已有角色 id */
  const roles = await manager.query('select id from roles');
  /** 学生档案数 */
  const students = await manager.query('select count(*)::int as n from teach_students');
  /** 家长关系数 */
  const relations = await manager.query('select count(*)::int as n from teach_student_relations');
  return {
    users: users.map((row) => ({ username: String(row.username), roles: row.roles ?? [] })),
    roleIds: roles.map((row) => String(row.id)),
    studentCount: students[0]?.n ?? 0,
    relationCount: relations[0]?.n ?? 0,
  };
}

/**
 * 主流程
 */
async function main() {
  /** 补进去的 .env 键 */
  const filled = loadEnvFallback();
  if (filled.length > 0) {
    say(`· 已从 .env 补入 ${filled.join('、')}（显式环境变量优先）`);
  }
  /** 缺的连接变量 */
  const missingDb = REQUIRED_DB_ENV.filter((key) => !process.env[key]);
  if (missingDb.length > 0) {
    throw new Error(`缺少数据库连接变量：${missingDb.join('、')}`);
  }

  // 注：必须先补好环境变量再 import，`data-source.js` 在模块加载时就会读 env 构造 DataSource。
  // Windows 下动态 import 绝对路径必须转成 file URL（`D:\...` 直接丢给 import 会报协议错误）。
  /** dist 内模块的 file URL */
  const distOf = (relative) => pathToFileURL(join(ROOT, 'dist/apps/api', relative)).href;
  const { default: dataSource } = await import(distOf('database/data-source.js'));
  const seed = await import(distOf('database/seed/family.seed.js'));
  const { hashPassword } = await import(distOf('shared/user/password.util.js'));

  /** 三个账号的明文密码（只存在于内存，不打印） */
  const passwords = seed.parseSeedPasswords(process.env);
  /** 学生档案字段 */
  const student = seed.studentSeedOf(process.env);

  await dataSource.initialize();
  try {
    /** 现状 */
    const state = await readState(dataSource.manager);
    /** 执行计划，注：不满足前置条件时这里直接抛错，不会写任何一行 */
    const plan = seed.planFamilySeed(state);
    say(
      `· 现状：账号 ${state.users.length} / 角色 ${state.roleIds.length} / ` +
        `学生档案 ${state.studentCount} / 家长关系 ${state.relationCount}`,
    );
    say(
      `· 计划：角色 +${plan.createRoles.length}（${plan.createRoles.map((r) => r.id).join('、') || '无'}）` +
        ` / 账号 +${plan.createUsers.length} / 重置角色 ${plan.refreshUserRoles.length}` +
        ` / 学生档案 ${plan.createStudent ? '+1' : '不变'} / 家长关系 ${plan.createRelation ? '+1' : '不变'}`,
    );

    if (seed.isEmptyPlan(plan)) {
      say('✓ 已全部就位，本次未写任何数据');
      return;
    }
    if (DRY_RUN) {
      say('· --dry-run：只预览，未写库');
      return;
    }

    /** 统一的时间戳，注：同一次 seed 的行用同一个时刻，便于事后辨认 */
    const now = Date.now();
    /** 创建信息（`create_*` 列） */
    const create = { userId: 0, at: now };
    /** 更新信息（`update_*` 列），注：`update_operate` 是非空列且无默认值 */
    const update = { userId: 0, operate: 'create', operateId: 0, reqId: 0, at: now };

    await dataSource.transaction(async (manager) => {
      for (const role of plan.createRoles) {
        await manager.getRepository('roles').insert({ ...role, status: true, create, update });
      }
      for (const account of plan.createUsers) {
        await manager.getRepository('users').insert({
          username: account.username,
          name: account.name,
          avatar: '',
          status: true,
          roles: account.roles,
          password: await hashPassword(passwords[account.username]),
          passwordAt: now,
          create,
          update,
        });
      }
      for (const account of plan.refreshUserRoles) {
        await manager
          .getRepository('users')
          .update({ username: account.username }, { roles: account.roles, update });
      }

      /** 按用户名取 id */
      const idOf = async (username) => {
        /** 查询结果 */
        const rows = await manager.query('select id from users where username = $1', [username]);
        if (!rows[0]) {
          throw new Error(`建号后查不到 ${username}，已回滚`);
        }
        return Number(rows[0].id);
      };

      /** 管理员账号 id，注：作为档案的创建者留痕 */
      const adminId = await idOf('marbleqi');
      /** 学生账号 id */
      const sonId = await idOf('son');
      /** 家长账号 id */
      const wifeId = await idOf('wife');

      if (plan.createStudent) {
        await manager.getRepository('teach_students').insert({
          name: student.name,
          grade: student.grade,
          accountUserId: sonId,
          createdByUserId: adminId,
          create,
          update,
        });
      }
      /** 学生档案 id（新建或沿用唯一的那一份） */
      const studentRows = await manager.query('select id from teach_students order by id limit 1');
      if (!studentRows[0]) {
        throw new Error('找不到学生档案，已回滚');
      }
      /** 学生档案 id */
      const studentId = Number(studentRows[0].id);

      if (plan.createRelation) {
        await manager.getRepository('teach_student_relations').insert({
          studentId,
          userId: wifeId,
          relation: 'parent',
          status: 'active',
          source: 'admin',
          confirmedAt: now,
          revokedAt: 0,
          create,
          update,
        });
      }

      // 注：孩子账号若早期手工建过档案、没回填 account_user_id，这里补上
      await manager.query(
        'update teach_students set account_user_id = $1 where id = $2 and account_user_id is null',
        [sonId, studentId],
      );
    });

    // 收尾：把结果打出来供核对（不含任何密码）
    for (const account of seed.FAMILY_ACCOUNTS) {
      /** 该账号的当前行 */
      const rows = await dataSource.query(
        'select id, username, roles from users where username = $1',
        [account.username],
      );
      /** 该行 */
      const row = rows[0];
      say(
        `  ${String(row.id).padStart(3)} ${String(row.username).padEnd(10)} ` +
          `${String(row.roles).padEnd(12)} ${account.label}`,
      );
    }
    /** 档案与关系的结果 */
    const links = await dataSource.query(
      'select s.id as student_id, s.account_user_id, r.user_id as parent_id ' +
        'from teach_students s left join teach_student_relations r on r.student_id = s.id ' +
        'and r.status = $1 order by s.id',
      ['active'],
    );
    for (const link of links) {
      say(
        `  学生档案 ${link.student_id} → 账号 ${link.account_user_id ?? '（未绑定）'}` +
          `；家长账号 ${link.parent_id ?? '（无关系）'}`,
      );
    }
    say('✓ 种完成');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
