/**
 * 连通性自检
 *
 * 用法：node ping.mjs
 *
 * 先跑它，再去识别图片。配错地址或密钥时，这里一句话就报出来；
 * 不先自检，往往要等到传完整页、识别完六题才失败，学生会以为"系统坏了"。
 */
import { loadConfig, request } from './config.mjs';

try {
  /** 配置，注：loadConfig 会在这里给出"缺地址/缺密钥"的可操作提示 */
  loadConfig();
  /** 自检结果 */
  const result = await request('capture/ping');
  console.log(`已连接：${result.studentName || '（未命名学生）'}（学生 ${result.studentId}）`);
  console.log(`权限：${(result.scopes ?? []).join(', ') || '无'}`);
} catch (error) {
  console.error(`自检失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
