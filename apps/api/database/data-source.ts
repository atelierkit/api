// 外部依赖
import { DataSource } from 'typeorm';
// 内部依赖
import { buildDataSourceOptions } from './data-source.options.js';

/**
 * 迁移 CLI 的数据源入口
 *
 * 用法（见 package.json 的 `migration:*` 脚本）：
 * `typeorm migration:run -d dist/apps/api/database/data-source.js`
 *
 * 注：**只有 CLI 加载本文件**，应用与单测都用 `data-source.options.ts` 的纯函数，
 * 免得"少一个环境变量就崩在模块加载阶段"。
 * 这里用 `export default` 是 typeorm CLI 的约定（它找模块的默认导出或具名导出里的 DataSource 实例）。
 */
export default new DataSource(buildDataSourceOptions());
