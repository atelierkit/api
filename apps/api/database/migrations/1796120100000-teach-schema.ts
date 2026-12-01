// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 教辅业务表（`teach_` 前缀）+ 学生 API Key 表（`api_keys`）
 *
 * 来源：教辅仓库 `1795815854626-init-schema` 中属于业务的那部分，**系统表部分已剔除** ——
 * 用户 / 角色 / 配置 / 操作与请求日志这些表在 `atelier` 库里本来就有（见基线迁移），
 * 合并方案 §4.1 要求它们"去前缀合一"，所以这里只建「原来库里没有的」：
 *
 * | 表 | 说明 |
 * | --- | --- |
 * | `teach_students` / `teach_student_relations` | 学生档案与家长关联 |
 * | `teach_wrong_questions` / `teach_capture_images` | 错题与采集原图 |
 * | `api_keys` | 学生 API Key，表名随系统表去前缀（`teach_api_keys` → `api_keys`） |
 *
 * 注 1：`teach_knowledge_points` 不在这里 —— 它在后续的 `AddKnowledgePoints` 迁移里建，
 * 保持教辅侧原来的迁移顺序，不合并成一条（迁移一旦上线就不改写，否则已执行与未执行的库会分叉）。
 * 注 2：`api_keys` 的约束与索引名一并去掉前缀（`uniq_api_keys_hash` / `idx_api_keys_student`），
 * 免得库里出现"表叫 api_keys、索引叫 uniq_teach_api_keys_hash"这种半合并状态。
 */
export class TeachSchema1796120100000 implements MigrationInterface {
  name = 'TeachSchema1796120100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "api_keys" ("id" SERIAL NOT NULL, "student_id" integer NOT NULL, "key_hash" text NOT NULL, "key_prefix" text NOT NULL DEFAULT '', "name" text NOT NULL DEFAULT '', "scopes" text array NOT NULL DEFAULT '{wq:write}', "expires_at" bigint NOT NULL DEFAULT '0', "revoked_at" bigint NOT NULL DEFAULT '0', "last_used_at" bigint NOT NULL DEFAULT '0', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_d12b51c63e93d53f2d955f6c6d1" PRIMARY KEY ("id"))`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."id" IS 'Key ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."student_id" IS '所属学生ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."key_hash" IS 'sha256(Key)'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."key_prefix" IS '可见前缀'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."name" IS '名称'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."scopes" IS '授权范围'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."expires_at" IS '过期时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."revoked_at" IS '撤销时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."last_used_at" IS '最近使用时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."create_user_id" IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."create_at" IS '创建时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."update_user_id" IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."update_operate" IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."update_operate_id" IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."update_req_id" IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "api_keys"."update_at" IS '更新时间'`);
    await queryRunner.query(`CREATE INDEX "idx_api_keys_student" ON "api_keys" ("student_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uniq_api_keys_hash" ON "api_keys" ("key_hash")`);
    await queryRunner.query(`CREATE INDEX "IDX_8e61052583774918e4e5a4f70b" ON "api_keys" ("update_operate_id")`);
    await queryRunner.query(`CREATE TABLE "teach_capture_images" ("id" SERIAL NOT NULL, "student_id" integer NOT NULL, "dedupe_key" text NOT NULL, "path" text NOT NULL, "thumb_path" text NOT NULL DEFAULT '', "width" integer NOT NULL DEFAULT '0', "height" integer NOT NULL DEFAULT '0', "bytes" integer NOT NULL DEFAULT '0', "mime" text NOT NULL DEFAULT 'image/jpeg', "note" text NOT NULL DEFAULT '', "status" text NOT NULL DEFAULT 'pending', "source" text NOT NULL DEFAULT 'workbuddy', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_6b58101905aa4d6ad25629f6aec" PRIMARY KEY ("id"))`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."id" IS '图片ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."student_id" IS '所属学生ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."dedupe_key" IS 'sha256(原始字节)'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."path" IS '原图相对路径'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."thumb_path" IS '缩略图相对路径'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."width" IS '宽'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."height" IS '高'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."bytes" IS '字节数'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."mime" IS 'MIME 类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."note" IS '学生补充说明原话'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."status" IS '处理进度'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."source" IS '来源'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."create_user_id" IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."create_at" IS '创建时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."update_user_id" IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."update_operate" IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."update_operate_id" IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."update_req_id" IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_capture_images"."update_at" IS '更新时间'`);
    await queryRunner.query(`CREATE INDEX "idx_teach_capture_images_student" ON "teach_capture_images" ("student_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uniq_teach_capture_images" ON "teach_capture_images" ("student_id", "dedupe_key")`);
    await queryRunner.query(`CREATE INDEX "IDX_7bc38ea763407e35da08e52083" ON "teach_capture_images" ("update_operate_id")`);
    await queryRunner.query(`CREATE TABLE "teach_students" ("name" text NOT NULL DEFAULT '', "grade" text NOT NULL DEFAULT '', "account_user_id" integer, "created_by_user_id" integer NOT NULL DEFAULT '0', "id" SERIAL NOT NULL, "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_c7151a816d71cf3e2abfaf85331" PRIMARY KEY ("id"))`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."name" IS '学生姓名'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."grade" IS '年级'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."account_user_id" IS '学生本人的登录账号ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."created_by_user_id" IS '创建者用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."id" IS '学生ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."update_user_id" IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."update_operate" IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."update_operate_id" IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."update_req_id" IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."update_at" IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."create_user_id" IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_students"."create_at" IS '创建时间'`);
    await queryRunner.query(`CREATE INDEX "idx_teach_students_account_user" ON "teach_students" ("account_user_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_952bfe0a26ddb287670c749a96" ON "teach_students" ("update_operate_id")`);
    await queryRunner.query(`CREATE TABLE "teach_student_relations" ("id" SERIAL NOT NULL, "student_id" integer NOT NULL, "user_id" integer NOT NULL, "relation" text NOT NULL DEFAULT 'parent', "status" text NOT NULL DEFAULT 'active', "source" text NOT NULL DEFAULT 'admin', "confirmed_at" bigint NOT NULL DEFAULT '0', "revoked_at" bigint NOT NULL DEFAULT '0', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_4655b9f6ef43de7ce64a085d5a7" PRIMARY KEY ("id"))`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."id" IS '关联ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."student_id" IS '学生ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."user_id" IS '账号ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."relation" IS '关系类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."status" IS '关系状态'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."source" IS '发起方'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."confirmed_at" IS '生效时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."revoked_at" IS '解除时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."create_user_id" IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."create_at" IS '创建时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."update_user_id" IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."update_operate" IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."update_operate_id" IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."update_req_id" IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_student_relations"."update_at" IS '更新时间'`);
    await queryRunner.query(`CREATE INDEX "idx_teach_student_relations_student" ON "teach_student_relations" ("student_id")`);
    await queryRunner.query(`CREATE INDEX "idx_teach_student_relations_user" ON "teach_student_relations" ("user_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uniq_teach_student_relations" ON "teach_student_relations" ("student_id", "user_id", "relation")`);
    await queryRunner.query(`CREATE INDEX "IDX_6049b29de316cf86c5235fbd84" ON "teach_student_relations" ("update_operate_id")`);
    await queryRunner.query(`CREATE TABLE "teach_wrong_questions" ("id" SERIAL NOT NULL, "student_id" integer NOT NULL, "image_id" integer, "seq" integer NOT NULL DEFAULT '0', "type" text NOT NULL DEFAULT 'fill', "stem" text NOT NULL DEFAULT '', "stem_latex" text NOT NULL DEFAULT '', "options" jsonb, "answer" text NOT NULL DEFAULT '', "student_answer" text NOT NULL DEFAULT '', "answer_struck" boolean NOT NULL DEFAULT false, "complete" boolean NOT NULL DEFAULT true, "verdict" text NOT NULL DEFAULT 'unknown', "node_ids" text array NOT NULL DEFAULT '{}', "cause_tags" text array NOT NULL DEFAULT '{}', "difficulty" integer NOT NULL DEFAULT '3', "confidence" real NOT NULL DEFAULT '0', "status" text NOT NULL DEFAULT 'draft', "mastery" integer NOT NULL DEFAULT '0', "mastery_source" text NOT NULL DEFAULT '', "review_count" integer NOT NULL DEFAULT '0', "last_review_at" bigint NOT NULL DEFAULT '0', "create_user_id" integer NOT NULL, "create_at" bigint NOT NULL DEFAULT '0', "update_user_id" integer NOT NULL, "update_operate" text NOT NULL, "update_operate_id" bigint NOT NULL DEFAULT '0', "update_req_id" bigint NOT NULL DEFAULT '0', "update_at" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_441a3a507f4ad11e1e167c564cb" PRIMARY KEY ("id"))`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."id" IS '题目ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."student_id" IS '所属学生ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."image_id" IS '来源图片ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."seq" IS '图内题号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."type" IS '题型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."stem" IS '题干'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."stem_latex" IS '题干 LaTeX'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."options" IS '选择题选项'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."answer" IS '正确答案'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."student_answer" IS '学生作答'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."answer_struck" IS '作答被划掉'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."complete" IS '题干是否完整'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."verdict" IS '判定'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."node_ids" IS '知识点ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."cause_tags" IS '错因标签'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."difficulty" IS '难度'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."confidence" IS '识别置信度'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."status" IS '状态'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."mastery" IS '掌握度'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."mastery_source" IS '掌握度来源'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."review_count" IS '复习次数'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."last_review_at" IS '最近复习时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."create_user_id" IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."create_at" IS '创建时间'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."update_user_id" IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."update_operate" IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."update_operate_id" IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."update_req_id" IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN "teach_wrong_questions"."update_at" IS '更新时间'`);
    await queryRunner.query(`CREATE INDEX "idx_teach_wrong_questions_student" ON "teach_wrong_questions" ("student_id")`);
    await queryRunner.query(`CREATE INDEX "idx_teach_wrong_questions_status" ON "teach_wrong_questions" ("status")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uniq_teach_wrong_questions_seq" ON "teach_wrong_questions" ("image_id", "seq")`);
    await queryRunner.query(`CREATE INDEX "IDX_9f8a8b92aac043e0596396f4cb" ON "teach_wrong_questions" ("update_operate_id")`);  }

  /**
   * 回滚：按依赖倒序删表
   *
   * 注：索引与注释随表消失，不单独 DROP；`api_keys` 先删（它引用 `student_id`），再删学生档案。
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "teach_wrong_questions"`);
    await queryRunner.query(`DROP TABLE "teach_student_relations"`);
    await queryRunner.query(`DROP TABLE "api_keys"`);
    await queryRunner.query(`DROP TABLE "teach_capture_images"`);
    await queryRunner.query(`DROP TABLE "teach_students"`);
  }
}
