// 外部依赖
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('迁移 CLI 的数据源入口', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('按环境变量构造 DataSource，且不会在导入时就连库', async () => {
    // 注：本文件是 typeorm CLI 的 -d 入口，必须在导入时就完成构造（CLI 不会帮你调工厂），
    // 所以单测只能「先给环境变量、再动态导入」，顺便守住"导入时不连库"这条。
    vi.stubEnv('POSTGRES_HOST', '127.0.0.1');
    vi.stubEnv('POSTGRES_PORT', '5432');
    vi.stubEnv('POSTGRES_DB', 'atelier_dev');
    vi.stubEnv('POSTGRES_USER', 'teach');
    vi.stubEnv('POSTGRES_PSW', 'secret');

    const { default: dataSource } = await import('./data-source.js');

    expect(dataSource.options).toMatchObject({
      type: 'postgres',
      database: 'atelier_dev',
      synchronize: false,
    });
    expect(dataSource.isInitialized).toBe(false);
  }, // 注：动态 import 会重走一遍 typeorm 的模块图（实测 3 秒+），
  // 并行跑全量用例时容易顶到默认的 5 秒上限。
  20_000);
});
