// 内部依赖
import { Baseline1796120000000 } from './1796120000000-baseline.js';
import { TeachSchema1796120100000 } from './1796120100000-teach-schema.js';
import { AddKnowledgePoints1796120200000 } from './1796120200000-AddKnowledgePoints.js';
import { AddReviewSchedule1796120300000 } from './1796120300000-AddReviewSchedule.js';
import { UniqueStudentAccount1796120400000 } from './1796120400000-UniqueStudentAccount.js';
import { AliyunContacts1796120500000 } from './1796120500000-AliyunContacts.js';
import { AddQuestionAnalysis1796207343606 } from './1796207343606-AddQuestionAnalysis.js';

/**
 * 迁移登记表
 *
 * 注：TypeORM 需要**显式**拿到迁移类（ESM 下不能用 glob 字符串，`dist` 里也没有 `.ts` 源文件）。
 * 新建迁移后把类加进这个数组，按时间戳升序；`AppDataSource`、`AppModule` 与 CLI 都只认这一处。
 *
 * 顺序即语义：
 * 1. `Baseline` —— `atelier` 库既有 25 张表（生产库登记为已执行，不重复跑）；
 * 2. `TeachSchema` —— 教辅业务表 + `api_keys`；
 * 3~5. 教辅侧原本的三条增量（知识点 / 复习调度 / 学生账号唯一）；
 * 6. `AliyunContacts` —— 云服务联系人表，生产库从未建过，补在这里；
 * 7. `AddQuestionAnalysis` —— 错题解析三问（错误情况 / 正确解法 / 思维链）与来源标记。
 */
export const MIGRATIONS: Function[] = [
  Baseline1796120000000,
  TeachSchema1796120100000,
  AddKnowledgePoints1796120200000,
  AddReviewSchedule1796120300000,
  UniqueStudentAccount1796120400000,
  AliyunContacts1796120500000,
  AddQuestionAnalysis1796207343606,
];
