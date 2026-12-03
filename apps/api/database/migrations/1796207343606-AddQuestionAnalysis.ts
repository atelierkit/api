// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 错题表补「解析内容」四列
 *
 * 背景：录错题不只是记下题目与对错，还要回答"我错在哪、正确路径是什么、每一步为什么"。
 * 四列分别承载这三问，`solution_source` 用于区分 AI 生成与人工修订。
 *
 * 注 1：前三列用 `NOT NULL + DEFAULT`，老数据直接取默认值，不需要回填 ——
 * 空字符串就是「暂无解析」，前端据此显示「解析待补」，不必再判 NULL。
 * 注 2：`thinking_chain` 允许为 NULL，且**不设默认 `[]`** —— 前端只判 `chain?.length` 一处；
 * 存 `[]` 会让"没生成"与"生成了但为空"两种情形混在一起。
 * 注 3：`down` 里不写 `COMMENT ON COLUMN`（列都要删了，注释语句没有意义）。
 */
export class AddQuestionAnalysis1796207343606 implements MigrationInterface {
  name = 'AddQuestionAnalysis1796207343606';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "error_analysis" text NOT NULL DEFAULT ''`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."error_analysis" IS '错误情况'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "solution" text NOT NULL DEFAULT ''`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."solution" IS '正确解法'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "thinking_chain" jsonb`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."thinking_chain" IS '解题思维链'`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" ADD "solution_source" text NOT NULL DEFAULT 'agent'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_wrong_questions"."solution_source" IS '解析来源'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "solution_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "thinking_chain"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "solution"`,
    );
    await queryRunner.query(
      `ALTER TABLE "teach_wrong_questions" DROP COLUMN "error_analysis"`,
    );
  }
}
