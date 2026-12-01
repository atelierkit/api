// 外部依赖
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
// 内部依赖
import { CreateEntity, UpdateEntity } from '@shared';

/**
 * 知识点表（扁平词表）
 *
 * 四个设计要点：
 * 1. **主键是文本编码而不是自增 ID**：`teach_wrong_questions.node_ids` 是 `text[]`，
 *    题目直接存知识点编码。用 slug（如 `math-g8-linear-equation`）而不是数字，
 *    是为了在库里扫一眼就能读懂，也让 agent 从页眉标题映射时有个稳定可引用的名字；
 * 2. **`aliases` 是自动归类的开关**：错题的知识点「优先取自页眉印刷标题」，
 *    而印刷标题（「第 3 章 一元一次方程」）与人写的名字往往不一致。
 *    没有别名表，就只能靠模糊匹配或者人工逐题点选；
 * 3. **没有 `parent_id`**：首期是扁平词表（方案 §7.1「知识点维护（扁平）」），
 *    树形结构等真需要分层复习时再说 —— 现在建树只会让录入多一层必填；
 * 4. **不提供删除**：题目里存的是编码，删掉一行会让历史题目的知识点悬空。
 *    下线一个知识点用 `status = false`（停用后不再出现在录入候选里，但历史题目仍能显示名字）。
 */
@Entity('teach_knowledge_points')
@Index('uniq_teach_knowledge_points_name', ['subject', 'name'], {
  unique: true,
})
export class KnowledgePointEntity {
  /** 知识点编码（slug），注：题目 `node_ids` 里存的就是它 */
  @PrimaryColumn({ type: 'text', name: 'id', comment: '知识点编码' })
  id!: string;

  /** 显示名，如「一元一次方程」 */
  @Column({ type: 'text', name: 'name', comment: '显示名' })
  name!: string;

  /** 学科，注：自由文本（如「数学」），用于筛选与分组，不参与权限判断 */
  @Column({ type: 'text', name: 'subject', default: '', comment: '学科' })
  @Index('idx_teach_knowledge_points_subject')
  subject!: string;

  /** 年级，注：自由文本，口径同 `teach_students.grade` */
  @Column({ type: 'text', name: 'grade', default: '', comment: '年级' })
  grade!: string;

  /**
   * 别名
   *
   * 注：页眉/章节目录里的印刷标题、常见简称都放这里，供 agent 把 OCR 出来的标题
   * 映射到编码。匹配是"精确命中任一别名"，所以别名要写全、不要写半句。
   */
  @Column({
    type: 'text',
    name: 'aliases',
    array: true,
    default: [],
    comment: '别名',
  })
  aliases!: string[];

  /** 排序，注：越小越靠前，同值按编码升序 */
  @Column({ type: 'int', name: 'sort', default: 0, comment: '排序' })
  sort!: number;

  /** 启用状态，注：停用后不再出现在录入候选里，但历史题目仍能显示名字 */
  @Column({ type: 'bool', name: 'status', default: true, comment: '启用状态' })
  status!: boolean;

  /** 创建者账号ID，注：知识点是共享词表，这一列只作溯源 */
  @Column({
    type: 'int',
    name: 'created_by_user_id',
    default: 0,
    comment: '创建者账号ID',
  })
  createdByUserId!: number;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;
}
