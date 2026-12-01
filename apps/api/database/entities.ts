// 内部依赖
// 注：这里**直接引实体文件，不走 `@shared` 桶**。桶会把 redis / email / 各 service
// 一并拉起来，迁移 CLI 只是建表却要先加载整套服务（实测多花 3 秒以上，单测里直接超时），
// 而实体只依赖 typeorm 与几个常量。
import { AliyunContactEntity, AliyunContactLogEntity } from '../aliyun/contact/contact.entity.js';
import { DockerEntity, DockerLogEntity } from '../cloud/docker/docker.entity.js';
import { KeyEntity, KeyLogEntity } from '../cloud/key/key.entity.js';
import { KongEntity, KongLogEntity } from '../cloud/kong/kong.entity.js';
import {
  KubernetesEntity,
  KubernetesLogEntity,
} from '../cloud/kubernetes/kubernetes.entity.js';
import { RemoteEntity, RemoteLogEntity } from '../cloud/remote/remote.entity.js';
import { AdjustFactorEntity } from '../data/entities/adjust-factor.entity.js';
import { BarEntity } from '../data/entities/bar.entity.js';
import { DataCoverageEntity } from '../data/entities/data-coverage.entity.js';
import { SecurityEntity } from '../data/entities/security.entity.js';
import { SyncRunEntity } from '../data/entities/sync-run.entity.js';
import { SyncTaskEntity } from '../data/entities/sync-task.entity.js';
import { TradeCalendarEntity } from '../data/entities/trade-calendar.entity.js';
import { CaptureImageEntity } from '../capture/capture-image.entity.js';
import { KnowledgePointEntity } from '../knowledge/knowledge-point.entity.js';
import { ApiKeyEntity } from '../shared/api-key/api-key.entity.js';
import { OperateEntity } from '../shared/operate/operate.entity.js';
import { ReqEntity } from '../shared/req/req.entity.js';
import { RoleEntity, RoleLogEntity } from '../shared/role/role.entity.js';
import {
  SettingEntity,
  SettingLogEntity,
} from '../shared/setting/setting.entity.js';
import { UserEntity, UserLogEntity } from '../shared/user/user.entity.js';
import { StudentEntity } from '../student/student.entity.js';
import { StudentRelationEntity } from '../student/student-relation.entity.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';

/**
 * 建库要覆盖的实体清单（唯一来源）
 *
 * 为什么是显式清单而不是 `autoLoadEntities`：
 * 迁移是"照这份清单建库"的，而 `autoLoadEntities` 只登记**被 `forFeature` 引用的**实体 ——
 * 一旦某个模块忘了 `forFeature`，同步模式下不会有任何症状（表早就在了），
 * 迁移却会少建一张表，直到换新库才炸。清单写死 + `entities.spec.ts` 对着磁盘上的
 * `*.entity.ts` 反向核对，才能把"新增实体却忘了登记"挡在提交门禁上。
 *
 * ⚠️ 新增实体时**两处都要改**：这里 + 一条新迁移（宁手写也不要重开 `synchronize`）。
 *
 * 表名口径（合并方案 §4.1）：系统表与运维业务表**不带前缀**，教辅业务表一律 `teach_` 前缀；
 * 一眼就能看出某张表属于哪个域，也是 `grep -r "teach_users"` 能作为验收项的前提。
 */
export const ENTITIES = [
  // 系统表（用户 / 角色 / 配置 / 日志 / API Key）
  ApiKeyEntity,
  OperateEntity,
  ReqEntity,
  RoleEntity,
  RoleLogEntity,
  SettingEntity,
  SettingLogEntity,
  UserEntity,
  UserLogEntity,
  // 运维业务表（云服务 / 行情数据）
  AliyunContactEntity,
  AliyunContactLogEntity,
  DockerEntity,
  DockerLogEntity,
  KeyEntity,
  KeyLogEntity,
  KongEntity,
  KongLogEntity,
  KubernetesEntity,
  KubernetesLogEntity,
  RemoteEntity,
  RemoteLogEntity,
  AdjustFactorEntity,
  BarEntity,
  DataCoverageEntity,
  SecurityEntity,
  SyncRunEntity,
  SyncTaskEntity,
  TradeCalendarEntity,
  // 教辅业务表（`teach_` 前缀）
  CaptureImageEntity,
  KnowledgePointEntity,
  StudentEntity,
  StudentRelationEntity,
  WrongQuestionEntity,
];

/**
 * 声明了 `@Entity` 但**不登记**的实体
 *
 * 注：`StudentLogEntity`（`teach_students_logs`）目前只有实体声明，没有任何服务写入，
 * 也从未在任何库上建过表。登记它会凭空多出一张空表，让"新库"与"现有库"结构不一致 ——
 * 等真要做学生档案审计时，再连同写入逻辑一起补一条迁移。
 */
export const UNREGISTERED_ENTITIES = ['teach_students_logs'];
