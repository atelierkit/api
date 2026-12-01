// 外部依赖
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
// 内部依赖
import { CreateEntity, LogEntity, UpdateEntity } from '@shared';

/**
 * 学生档案基类
 *
 * 注：**档案与登录账号是两回事**。低龄学生由家长代管，`account_user_id` 为空即可，
 * 不需要邮箱也不需要密码；等学生有了自己的账号再填这个字段，不必迁移数据。
 */
export abstract class StudentBaseEntity {
  /** 学生姓名 */
  @Column({ type: 'text', name: 'name', default: '', comment: '学生姓名' })
  name!: string;

  /** 年级，注：自由文本（如「八年级」），用于展示与统计，不参与权限判断 */
  @Column({ type: 'text', name: 'grade', default: '', comment: '年级' })
  grade!: string;

  /** 学生本人的登录账号ID，为空表示由家长代管、不能登录学生端 */
  @Column({
    type: 'int',
    name: 'account_user_id',
    nullable: true,
    default: null,
    comment: '学生本人的登录账号ID',
  })
  accountUserId!: number | null;

  /** 创建者用户ID，注：仅作溯源（谁建的档案），**不代表归属** —— 归属看关联表 */
  @Column({
    type: 'int',
    name: 'created_by_user_id',
    default: 0,
    comment: '创建者用户ID',
  })
  createdByUserId!: number;

  /** 更新信息 */
  @Column(() => UpdateEntity)
  update!: UpdateEntity;
}

/** 学生档案表 */
@Entity('teach_students')
// 注：部分唯一索引而不是普通索引 —— 一个登录账号只能对应一份学生档案，
// 否则同一账号的 scopeOf() 会命中两行（取哪一行取决于查询顺序），
// 学生端“我是谁”就变得不确定。空值（家长代管、不能登录）不受唯一约束。
@Index('uniq_teach_students_account_user', ['accountUserId'], {
  unique: true,
  where: '"account_user_id" IS NOT NULL',
})
export class StudentEntity extends StudentBaseEntity {
  /** 学生ID */
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: '学生ID' })
  id!: number;

  /** 创建信息 */
  @Column(() => CreateEntity)
  create!: CreateEntity;
}

/** 学生档案日志表 */
@Entity('teach_students_logs')
export class StudentLogEntity extends StudentBaseEntity {
  /** 学生ID（文本形式，日志表统一用 text 存业务主键） */
  @Column({ type: 'text', name: 'id', comment: '学生ID' })
  id!: string;

  /** 日志信息 */
  @Column(() => LogEntity)
  log!: LogEntity;
}
