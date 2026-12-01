// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import { PG_DEFAULT_PORT, PG_EXTRA, readPgOptions } from './db.options.js';

/** 一份完整的连接参数 */
const ENV = {
  POSTGRES_HOST: '192.168.1.3',
  POSTGRES_PORT: '5432',
  POSTGRES_DB: 'atelier_dev',
  POSTGRES_USER: 'teach',
  POSTGRES_PSW: 'secret',
};

describe('数据库连接参数', () => {
  it('从环境变量读出五个字段', () => {
    expect(readPgOptions({ ...ENV })).toEqual({
      host: '192.168.1.3',
      port: 5432,
      database: 'atelier_dev',
      username: 'teach',
      password: 'secret',
    });
  });

  it('端口按整数解析；没配时回落到 5432', () => {
    expect(readPgOptions({ ...ENV, POSTGRES_PORT: '6543' }).port).toBe(6543);
    const { POSTGRES_PORT: _omit, ...withoutPort } = ENV;
    expect(readPgOptions(withoutPort).port).toBe(PG_DEFAULT_PORT);
  });

  it.each([
    ['POSTGRES_HOST', '未配置数据库地址'],
    ['POSTGRES_DB', '未配置数据库名'],
    ['POSTGRES_USER', '未配置数据库用户'],
    ['POSTGRES_PSW', '未配置数据库密码'],
  ])('%s 缺失时抛出「%s」', (key, message) => {
    const env: NodeJS.ProcessEnv = { ...ENV };
    delete env[key];
    expect(() => readPgOptions(env)).toThrow(message);
  });

  it('连接池保留空闲连接并设了超时（跨网络冷连接握手要数秒）', () => {
    expect(PG_EXTRA.keepAlive).toBe(true);
    expect(PG_EXTRA.max).toBeGreaterThan(1);
    expect(PG_EXTRA.idleTimeoutMillis).toBeGreaterThan(
      PG_EXTRA.connectionTimeoutMillis,
    );
    expect(PG_EXTRA.statement_timeout).toBe(30000);
  });
});
