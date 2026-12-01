// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 学生档案的登录账号改为「部分唯一索引」
 *
 * 原来的 `idx_teach_students_account_user` 是普通索引：一个账号可以被绑到两份档案，
 * 而 `scopeOf()` 按 `account_user_id` 取“我是谁”时只会取第一行 —— 学生端看到的范围
 * 取决于查询顺序，属于不可复现的越权/漏权。
 *
 * 注 1：用部分唯一索引（`WHERE account_user_id IS NOT NULL`）而不是全表唯一 ——
 * 低龄学生由家长代管、没有登录账号，空值可以有任意多行。
 * 注 2：当前库里没有任何已绑定的账号，直接建唯一索引不会冲突；若换到已有重复绑定的库，
 * 需要先人工解绑（迁移报 23505 是预期行为，不要改成忽略冲突）。
 */
export class UniqueStudentAccount1796120400000 implements MigrationInterface {
  name = 'UniqueStudentAccount1796120400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "idx_teach_students_account_user"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uniq_teach_students_account_user" ON "teach_students" ("account_user_id") WHERE "account_user_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "uniq_teach_students_account_user"`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_teach_students_account_user" ON "teach_students" ("account_user_id")`,
    );
  }
}
