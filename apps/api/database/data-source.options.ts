// 外部依赖
import 'reflect-metadata';
import { type DataSourceOptions } from 'typeorm';
// 内部依赖
import { PG_EXTRA, readPgOptions } from './db.options.js';
import { ENTITIES } from './entities.js';
import { MIGRATIONS } from './migrations/index.js';

/**
 * 组装 TypeORM 连接参数
 *
 * 三处用途共用：`AppModule` 启动连接、迁移 CLI（`-d dist/apps/api/database/data-source.js`）、
 * 以及单测里对"实体清单与迁移清单"的断言。
 *
 * 注：这里**只算参数、不建 DataSource**，所以没有副作用（不读环境变量就不会抛错）。
 * 真正构造数据源的 `data-source.ts` 只在 CLI 里被加载 —— 若把 `new DataSource()` 写在本文件顶层，
 * 任何 import 它的单测都会因为缺 `POSTGRES_*` 直接崩在模块加载阶段。
 *
 * @param env 环境变量（默认取 `process.env`，单测可注入）
 * @returns TypeORM 连接参数
 */
export function buildDataSourceOptions(
  env: NodeJS.ProcessEnv = process.env,
): DataSourceOptions {
  return {
    type: 'postgres',
    ...readPgOptions(env),
    entities: ENTITIES,
    migrations: MIGRATIONS,
    /**
     * 迁移台账表名
     *
     * 注：用 TypeORM 的默认名 `migrations`。教辅侧原叫 `teach_migrations`（那时库里所有表都带前缀），
     * 合并后系统表已无前缀，再保留 `teach_` 反而成了唯一的例外。
     */
    migrationsTableName: 'migrations',
    /**
     * 表结构只由迁移决定
     *
     * 注：`synchronize` 必须**恒为 false**。原实现在 dev / demo 下开着它，开发库会按实体静默补齐差异，
     * 迁移文件随之失真 —— 本地按实体建库、CI 与生产按迁移建库，两边悄悄不一样，
     * 而症状只在换新库时才出现。这条没有"开发环境例外"，别再按 `NODE_ENV` 把它打开。
     */
    synchronize: false,
    /**
     * 是否在应用启动时自动执行未跑过的迁移
     *
     * 注：默认关闭（`MIGRATIONS_RUN=true` 才开）。自动迁移在单实例部署上方便，
     * 但多实例同时启动会互相抢同一张迁移表；默认关掉，由部署脚本显式执行一次更可控。
     */
    migrationsRun: env.MIGRATIONS_RUN === 'true',
    logging: ['error'],
    extra: { ...PG_EXTRA },
  };
}
