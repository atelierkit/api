// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import { buildDataSourceOptions } from './data-source.options.js';
import { PG_EXTRA } from './db.options.js';
import { ENTITIES } from './entities.js';
import { MIGRATIONS } from './migrations/index.js';

/** 一份完整的连接参数 */
const ENV = {
  POSTGRES_HOST: '192.168.1.3',
  POSTGRES_PORT: '5432',
  POSTGRES_DB: 'atelier_dev',
  POSTGRES_USER: 'atelier',
  POSTGRES_PSW: 'secret',
};

describe('数据源参数', () => {
  it('结构只由迁移决定 —— synchronize 恒为 false（dev / demo 也不例外）', () => {
    // 注：原实现按 NODE_ENV 在 dev/demo 下开 synchronize。开着它，开发库会按实体
    // 静默补齐差异，迁移文件随之失真：本地按实体建库、生产按迁移建库，两边悄悄不一样。
    for (const profile of ['dev', 'demo', 'prod', undefined]) {
      const options = buildDataSourceOptions({ ...ENV, NODE_ENV: profile });
      expect(options).toMatchObject({ type: 'postgres', synchronize: false });
    }
  });

  it('默认不在应用启动时自动迁移，MIGRATIONS_RUN=true 才开', () => {
    expect(buildDataSourceOptions({ ...ENV }).migrationsRun).toBe(false);
    expect(
      buildDataSourceOptions({ ...ENV, MIGRATIONS_RUN: 'false' }).migrationsRun,
    ).toBe(false);
    expect(
      buildDataSourceOptions({ ...ENV, MIGRATIONS_RUN: 'true' }).migrationsRun,
    ).toBe(true);
  });

  it('实体清单与迁移清单与单一来源是同一个引用（不是拷贝）', () => {
    const options = buildDataSourceOptions({ ...ENV });
    expect(options.entities).toBe(ENTITIES);
    expect(options.migrations).toBe(MIGRATIONS);
    // 至少有一条迁移：没有迁移时生产的 synchronize=false 意味着一张表都不会建
    expect(MIGRATIONS.length).toBeGreaterThan(0);
  });

  it('迁移台账表用默认名 migrations（系统表已去 teach_ 前缀）', () => {
    expect(buildDataSourceOptions({ ...ENV }).migrationsTableName).toBe(
      'migrations',
    );
  });

  it('迁移按时间戳升序登记，基线排第一', () => {
    // 注：TypeORM 按类名末尾的时间戳排序执行，登记数组的顺序只是巧合好看；
    // 这里守住的是「基线必须最早」—— 它一旦排在业务表之后，空库建表会因缺表而失败。
    /** 从类名解析出的时间戳 */
    const stamps = MIGRATIONS.map((item) => Number(/(\d{13})$/.exec(item.name)?.[1]));
    expect(stamps.every((value) => Number.isFinite(value))).toBe(true);
    expect([...stamps].sort((a, b) => a - b)).toEqual(stamps);
    expect(MIGRATIONS[0].name).toBe('Baseline1796120000000');
  });

  it('连接池参数照搬 PG_EXTRA（跨网络冷连接要保留空闲连接）', () => {
    const options = buildDataSourceOptions({ ...ENV });
    expect(options.extra).toEqual(PG_EXTRA);
    expect(options.logging).toEqual(['error']);
  });

  it('缺环境变量时在构造参数阶段就报错（而不是等到第一次查询）', () => {
    expect(() => buildDataSourceOptions({})).toThrow('未配置数据库地址');
  });
});
