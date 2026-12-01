/**
 * PostgreSQL 连接参数：读取 + 校验
 *
 * 注：应用（`AppModule`）与迁移 CLI（`database/data-source.ts`）必须走**同一份**读取逻辑。
 * 两边各写一套的直接后果是「服务连的是 A 库、迁移落在 B 库」这类只在部署时暴露的问题，
 * 而本地因为只连一个库，永远发现不了。
 */

/** PostgreSQL 连接参数（已校验非空） */
export interface PgConnectionOptions {
  /** 数据库地址 */
  host: string;
  /** 数据库端口 */
  port: number;
  /** 数据库名 */
  database: string;
  /** 数据库用户 */
  username: string;
  /** 数据库密码 */
  password: string;
}

/** 未配置端口时的默认值 */
export const PG_DEFAULT_PORT = 5432;

/**
 * 连接池与超时参数
 *
 * 注：数据库可能为跨网络访问，冷连接握手实测需数秒；空闲连接保留时间过短，
 * 会导致每次打开页面都要重新建连（首个请求变慢，甚至超出连接超时后失败）。
 */
export const PG_EXTRA = {
  max: 20,
  idleTimeoutMillis: 300000,
  connectionTimeoutMillis: 30000,
  statement_timeout: 30000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 5000,
} as const;

/**
 * 读取并校验连接参数
 *
 * @param env 环境变量（默认取 `process.env`，单测可注入）
 * @returns 已校验的连接参数
 */
export function readPgOptions(
  env: NodeJS.ProcessEnv = process.env,
): PgConnectionOptions {
  if (!env.POSTGRES_HOST) {
    throw new Error('未配置数据库地址');
  }
  /** 数据库地址 */
  const host = env.POSTGRES_HOST;

  if (!env.POSTGRES_DB) {
    throw new Error('未配置数据库名');
  }
  /** 数据库名 */
  const database = env.POSTGRES_DB;

  /** 数据库端口 */
  const port = env.POSTGRES_PORT
    ? parseInt(env.POSTGRES_PORT, 10)
    : PG_DEFAULT_PORT;

  if (!env.POSTGRES_USER) {
    throw new Error('未配置数据库用户');
  }
  /** 数据库用户 */
  const username = env.POSTGRES_USER;

  if (!env.POSTGRES_PSW) {
    throw new Error('未配置数据库密码');
  }
  /** 数据库密码 */
  const password = env.POSTGRES_PSW;

  return { host, port, database, username, password };
}
