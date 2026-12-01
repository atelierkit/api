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
import {
  CAPTURE_PENDING,
  CAPTURE_SOURCE_WORKBUDDY,
  type CaptureStatus,
} from './capture.constant.js';

/**
 * 采集图片表（一张图一条）
 *
 * 为什么与题目分成两张表：实测一页 6 题（见 `wrong-question-capture-design-2026-11-26.md` §12），
 * "一图一题"的模型表达不了一页多题。拆开后 `1张图 : n道题`，且题目可脱离图片手动录入。
 *
 * 幂等：`UNIQUE(student_id, dedupe_key)`，`dedupe_key = sha256(收到的原始字节)`。
 * ⚠️ **必须用原始字节**：手机发送端会重采样压缩（实测 1600×2133 / 284 KB），
 * 若按"归一化后的图"算哈希，同一张原图经不同压缩路径会得到不同哈希，去重直接失效。
 */
@Entity('teach_capture_images')
@Index('uniq_teach_capture_images', ['studentId', 'dedupeKey'], {
  unique: true,
})
export class CaptureImageEntity {
  /** 图片ID */
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: '图片ID' })
  id!: number;

  /** 所属学生ID，注：由 API Key 决定，不来自请求体 */
  @Column({ type: 'int', name: 'student_id', comment: '所属学生ID' })
  @Index('idx_teach_capture_images_student')
  studentId!: number;

  /** 去重键：sha256(原始字节) */
  @Column({ type: 'text', name: 'dedupe_key', comment: 'sha256(原始字节)' })
  dedupeKey!: string;

  /** 原图相对路径 */
  @Column({ type: 'text', name: 'path', comment: '原图相对路径' })
  path!: string;

  /** 缩略图相对路径，注：列表页只加载缩略图，避免一次拖出几十张原图 */
  @Column({
    type: 'text',
    name: 'thumb_path',
    default: '',
    comment: '缩略图相对路径',
  })
  thumbPath!: string;

  /** 宽 */
  @Column({ type: 'int', name: 'width', default: 0, comment: '宽' })
  width!: number;

  /** 高 */
  @Column({ type: 'int', name: 'height', default: 0, comment: '高' })
  height!: number;

  /** 字节数 */
  @Column({ type: 'int', name: 'bytes', default: 0, comment: '字节数' })
  bytes!: number;

  /** MIME 类型 */
  @Column({
    type: 'text',
    name: 'mime',
    default: 'image/jpeg',
    comment: 'MIME 类型',
  })
  mime!: string;

  /**
   * 学生提交时那句补充说明的原话
   *
   * 注：这是**错因的唯一来源** —— 图片里只有对错，没有"为什么错"。
   * 原话必须保留，不要只存映射后的标签：家长回看时"孩子说忘了一正一负"比一个 `calc` 有用得多。
   */
  @Column({
    type: 'text',
    name: 'note',
    default: '',
    comment: '学生补充说明原话',
  })
  note!: string;

  /** 处理进度（pending / parsed / archived / discarded） */
  @Column({
    type: 'text',
    name: 'status',
    default: CAPTURE_PENDING,
    comment: '处理进度',
  })
  status!: CaptureStatus;

  /** 来源 */
  @Column({
    type: 'text',
    name: 'source',
    default: CAPTURE_SOURCE_WORKBUDDY,
    comment: '来源',
  })
  source!: string;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;

  /** 长整型转数字 */
  @AfterLoad()
  loadNumbers() {
    this.bytes = this.bytes ? Number(this.bytes) : 0;
  }
}
