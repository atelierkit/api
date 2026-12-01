// 外部依赖
import {
  AfterLoad,
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
// 内部依赖
import { CreateEntity, UpdateEntity } from '../common/common.entity.js';
import { SCOPE_WQ_WRITE } from './api-key.constant.js';

/**
 * 学生 API Key 表
 *
 * 设计要点：
 * 1. **一人一把 Key，Key 即身份** —— 服务端由 Key 反查 `student_id`，请求里不必再传学生ID，
 *    也就没有"传错别人的ID"这条路；
 * 2. **只存 `sha256(key)`**，不存明文：库泄露一次不等于所有 Key 泄露；
 * 3. 保留 `key_prefix`（前 8 位）供后台列表辨认，避免为了"看清楚是哪个 Key"而回显明文。
 */
@Entity('api_keys')
export class ApiKeyEntity {
  /** Key ID */
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: 'Key ID' })
  id!: number;

  /** 所属学生ID，注：由 Key 反查身份，因此这一列是权限的唯一依据 */
  @Column({ type: 'int', name: 'student_id', comment: '所属学生ID' })
  @Index('idx_api_keys_student')
  studentId!: number;

  /** Key 的 sha256（十六进制），唯一 */
  @Column({ type: 'text', name: 'key_hash', comment: 'sha256(Key)' })
  @Index('uniq_api_keys_hash', { unique: true })
  keyHash!: string;

  /** Key 的可见前缀，如 `wqk_7f3a` */
  @Column({
    type: 'text',
    name: 'key_prefix',
    default: '',
    comment: '可见前缀',
  })
  keyPrefix!: string;

  /** 名称，便于区分设备，如「戚泽然的手机」 */
  @Column({ type: 'text', name: 'name', default: '', comment: '名称' })
  name!: string;

  /** 授权范围 */
  @Column({
    type: 'text',
    name: 'scopes',
    array: true,
    default: [SCOPE_WQ_WRITE],
    comment: '授权范围',
  })
  scopes!: string[];

  /** 过期时间（毫秒），0 表示不过期 */
  @Column({
    type: 'bigint',
    name: 'expires_at',
    default: 0,
    comment: '过期时间',
  })
  expiresAt!: number;

  /** 撤销时间（毫秒），0 表示未撤销 */
  @Column({
    type: 'bigint',
    name: 'revoked_at',
    default: 0,
    comment: '撤销时间',
  })
  revokedAt!: number;

  /** 最近使用时间（毫秒），注：用于发现"长期不用的 Key"，不参与鉴权 */
  @Column({
    type: 'bigint',
    name: 'last_used_at',
    default: 0,
    comment: '最近使用时间',
  })
  lastUsedAt!: number;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;

  /** 长整型转数字 */
  @AfterLoad()
  loadNumbers() {
    this.expiresAt = this.expiresAt ? Number(this.expiresAt) : 0;
    this.revokedAt = this.revokedAt ? Number(this.revokedAt) : 0;
    this.lastUsedAt = this.lastUsedAt ? Number(this.lastUsedAt) : 0;
  }
}
