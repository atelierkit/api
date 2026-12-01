// 外部依赖
import {
  AfterLoad,
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
// 内部依赖
import { CreateEntity, UpdateEntity } from '@shared';

/** 关系类型：家长 */
export const RELATION_PARENT = 'parent';
/** 关系类型：老师（预留，暂不签发） */
export const RELATION_TEACHER = 'teacher';
/** 关系类型取值 */
export const RELATION_TYPES = [RELATION_PARENT, RELATION_TEACHER] as const;
/** 关系类型 */
export type RelationType = (typeof RELATION_TYPES)[number];

/** 状态：待确认（家长申请、学生未同意时用，首期不产生） */
export const RELATION_PENDING = 'pending';
/** 状态：已生效 */
export const RELATION_ACTIVE = 'active';
/** 状态：已解除，注：解除不删行，保留历史 */
export const RELATION_REVOKED = 'revoked';
/** 状态取值 */
export const RELATION_STATUSES = [
  RELATION_PENDING,
  RELATION_ACTIVE,
  RELATION_REVOKED,
] as const;
/** 关系状态 */
export type RelationStatus = (typeof RELATION_STATUSES)[number];

/** 发起方：学生出码邀请 */
export const RELATION_SOURCE_STUDENT = 'student';
/** 发起方：管理员手工绑定 */
export const RELATION_SOURCE_ADMIN = 'admin';

/**
 * 学生与账号的关联表
 *
 * 为什么必须是一张表而不是 `students.owner_user_id`：
 * 1. 一个学生可能有父母两个家长；
 * 2. 学生可以先自学、后邀请家长（归属要能事后追加）；
 * 3. 一个家长可能有多个孩子；
 * 4. `teacher` 也要挂在这种关系上，只是类型不同。
 */
@Entity('teach_student_relations')
@Index('uniq_teach_student_relations', ['studentId', 'userId', 'relation'], {
  unique: true,
})
export class StudentRelationEntity {
  /** 关联ID */
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: '关联ID' })
  id!: number;

  /** 学生ID */
  @Column({ type: 'int', name: 'student_id', comment: '学生ID' })
  @Index('idx_teach_student_relations_student')
  studentId!: number;

  /** 账号ID（家长或老师） */
  @Column({ type: 'int', name: 'user_id', comment: '账号ID' })
  @Index('idx_teach_student_relations_user')
  userId!: number;

  /** 关系类型（parent / teacher） */
  @Column({
    type: 'text',
    name: 'relation',
    default: RELATION_PARENT,
    comment: '关系类型',
  })
  relation!: string;

  /** 状态（pending / active / revoked） */
  @Column({
    type: 'text',
    name: 'status',
    default: RELATION_ACTIVE,
    comment: '关系状态',
  })
  status!: string;

  /** 发起方（student / admin），注：用于回答「这段关系是谁发起的」 */
  @Column({
    type: 'text',
    name: 'source',
    default: RELATION_SOURCE_ADMIN,
    comment: '发起方',
  })
  source!: string;

  /** 生效时间 */
  @Column({
    type: 'bigint',
    name: 'confirmed_at',
    default: 0,
    comment: '生效时间',
  })
  confirmedAt!: number;

  /** 解除时间，0 表示未解除 */
  @Column({
    type: 'bigint',
    name: 'revoked_at',
    default: 0,
    comment: '解除时间',
  })
  revokedAt!: number;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;

  /**
   * 长整型转数字
   *
   * 注：`bigint` 经 pg 驱动返回的是**字符串**，不转会让接口里 `confirmedAt` 是 `"1795…"`，
   * 而同一份 JSON 里其它时间戳都是数字 —— 前端排序与差值计算会静默出错。
   * 2026-11-27 真实库联调时暴露。
   */
  @AfterLoad()
  loadNumbers() {
    this.confirmedAt = this.confirmedAt ? Number(this.confirmedAt) : 0;
    this.revokedAt = this.revokedAt ? Number(this.revokedAt) : 0;
  }
}
