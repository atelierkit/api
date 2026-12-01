// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 新增知识点表 `teach_knowledge_points`
 *
 * 注：本文件由 `yarn migration:generate` 生成后**只做了规范化**（单引号、去双空格、
 * 补注释、down 只删表），SQL 与生成结果等价。
 *
 * 表是三张业务表的补充：错题的 `node_ids` 存的是本表的 `id`（文本编码），
 * 所以这张表要先存在，录题时的知识点才有地方落。
 */
export class AddKnowledgePoints1796120200000 implements MigrationInterface {
  name = 'AddKnowledgePoints1796120200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "teach_knowledge_points" ("id" text NOT NULL, "name" text NOT NULL, "subject" text NOT NULL DEFAULT '', "grade" text NOT NULL DEFAULT '', "aliases" text array NOT NULL DEFAULT '{}', "sort" integer NOT NULL DEFAULT '0', "status" boolean NOT NULL DEFAULT true, "created_by_user_id" integer NOT NULL DEFAULT '0', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_52acd60909655df8026cb82ccd3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."id" IS '知识点编码'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."name" IS '显示名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."subject" IS '学科'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."grade" IS '年级'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."aliases" IS '别名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."sort" IS '排序'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."status" IS '启用状态'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."created_by_user_id" IS '创建者账号ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."create_user_id" IS '创建用户ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."create_at" IS '创建时间'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."update_user_id" IS '更新用户ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."update_operate" IS '操作类型'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."update_operate_id" IS '操作序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."update_req_id" IS '请求序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "teach_knowledge_points"."update_at" IS '更新时间'`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_teach_knowledge_points_subject" ON "teach_knowledge_points" ("subject")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uniq_teach_knowledge_points_name" ON "teach_knowledge_points" ("subject", "name")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_de1c4fd3b483c64e7405e16523" ON "teach_knowledge_points" ("update_operate_id")`,
    );
  }

  /**
   * 回滚：只删表
   *
   * 注：索引随表一并消失，单独 DROP INDEX 还会被生成器带上 `"public".` 前缀 ——
   * 迁移必须与 schema 无关，所以这里只保留删表（与初始迁移同一口径）。
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "teach_knowledge_points"`);
  }
}
