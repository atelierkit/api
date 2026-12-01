// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 错题表补复习调度字段
 *
 * 注 1：本文件由 `yarn migration:generate` 生成后**只做了规范化**（单引号、去双空格、
 * 补注释、down 只留 DROP），SQL 与生成结果等价。
 * 注 2：四列都是 `NOT NULL + DEFAULT`，已有行直接取默认值，不需要回填 ——
 * `next_review_at = 0` 就是「待复习」，复习队列把 0 当作立即到期，
 * 这样 M4 之前已确认的题不会因为缺省值被永久排在队尾。
 * 注 3：`down` 里不写 `COMMENT ON COLUMN` —— 列都要删了，注释语句没有意义，
 * 且生成的注释语句排在 DROP 之后，在部分 PG 版本上会报「列不存在」。
 */
export class AddReviewSchedule1796120300000 implements MigrationInterface {
  name = 'AddReviewSchedule1796120300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "next_review_at" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."next_review_at" IS '下次复习时间'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "interval_days" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."interval_days" IS '复习间隔(天)'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "ease_factor" real NOT NULL DEFAULT '2.5'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."ease_factor" IS '难度系数'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "lapses" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."lapses" IS '遗忘次数'`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_teach_wrong_questions_due" ON "teach_wrong_questions" ("student_id", "status", "next_review_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "idx_teach_wrong_questions_due"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "lapses"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "ease_factor"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "interval_days"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "next_review_at"`,
    );
  }
}
