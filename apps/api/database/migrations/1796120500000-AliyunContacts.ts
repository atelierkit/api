// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 补建阿里云申请联系人表（`aliyun_contacts` / `aliyun_contacts_logs`）
 *
 * 为什么需要这一条：这两张表在 `synchronize` 时代就随模块加了实体，但**生产库上从未建过**
 * （2026-12-01 的 `pg_dump` 里没有它们，25 张表里只有云服务与行情）。关掉 `synchronize` 后，
 * 没有迁移就等于这张表永远不存在 —— 一进「联系人」页面就是 `relation does not exist`。
 *
 * 注 1：列名与 `ContactBaseEntity` / `CreateEntity` / `UpdateEntity` / `LogEntity` 逐字对齐；
 * 索引名用 TypeORM 的默认算法（`IDX_` + `sha1(表名_列名)` 前 26 位），这样将来
 * `migration:generate` 不会因为「索引名不一致」生成一条改名迁移。
 * 注 2：`is_default` / `status` 是 `bool`，默认值必须写成 `false` / `true`（不是 `'0'` / `'1'`）。
 * 注 3：日志表用 `log_id BIGSERIAL` 作主键，业务字段与主表同构 —— 与其它 `_logs` 表一致。
 */
export class AliyunContacts1796120500000 implements MigrationInterface {
  name = 'AliyunContacts1796120500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- aliyun_contacts ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS aliyun_contacts (
      name text NOT NULL DEFAULT '',
      username text NOT NULL,
      email text NOT NULL,
      phone text NOT NULL,
      province text NOT NULL DEFAULT '',
      city text NOT NULL DEFAULT '',
      is_default boolean NOT NULL DEFAULT false,
      status boolean NOT NULL DEFAULT true,
      id integer NOT NULL,
      update_user_id integer NOT NULL,
      update_operate text NOT NULL,
      update_operate_id bigint NOT NULL DEFAULT '0',
      update_req_id bigint NOT NULL DEFAULT '0',
      update_at bigint NOT NULL DEFAULT '0',
      create_user_id integer NOT NULL,
      create_at bigint NOT NULL DEFAULT '0'
    )`);
    await queryRunner.query(
      `CREATE SEQUENCE IF NOT EXISTS aliyun_contacts_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`,
    );
    await queryRunner.query(
      `ALTER SEQUENCE aliyun_contacts_id_seq OWNED BY aliyun_contacts.id`,
    );
    await queryRunner.query(
      `ALTER TABLE aliyun_contacts ALTER COLUMN id SET DEFAULT nextval('aliyun_contacts_id_seq'::regclass)`,
    );
    await queryRunner.query(
      `ALTER TABLE aliyun_contacts ADD CONSTRAINT "PK_aliyun_contacts" PRIMARY KEY (id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_3a8909954cc4e0669fbae75f4e" ON aliyun_contacts USING btree (update_operate_id)`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.name IS '备注名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.username IS '申请人姓名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.email IS '申请人邮箱'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.phone IS '申请人手机号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.province IS '省份'`,
    );
    await queryRunner.query(`COMMENT ON COLUMN aliyun_contacts.city IS '城市'`);
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.is_default IS '是否默认联系人'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.status IS '启用状态'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.id IS '联系人ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.update_user_id IS '更新用户ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.update_operate IS '操作类型'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.update_operate_id IS '操作序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.update_req_id IS '请求序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.update_at IS '更新时间'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.create_user_id IS '创建用户ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts.create_at IS '创建时间'`,
    );

    // ---- aliyun_contacts_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS aliyun_contacts_logs (
      name text NOT NULL DEFAULT '',
      username text NOT NULL,
      email text NOT NULL,
      phone text NOT NULL,
      province text NOT NULL DEFAULT '',
      city text NOT NULL DEFAULT '',
      is_default boolean NOT NULL DEFAULT false,
      status boolean NOT NULL DEFAULT true,
      log_id BIGSERIAL NOT NULL,
      id integer NOT NULL,
      update_user_id integer NOT NULL,
      update_operate text NOT NULL,
      update_operate_id bigint NOT NULL DEFAULT '0',
      update_req_id bigint NOT NULL DEFAULT '0',
      update_at bigint NOT NULL DEFAULT '0'
    )`);
    await queryRunner.query(
      `ALTER TABLE aliyun_contacts_logs ADD CONSTRAINT "PK_aliyun_contacts_logs" PRIMARY KEY (log_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_c6e687c10a3761977ba68fd9c7" ON aliyun_contacts_logs USING btree (id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_358d44469940e709ba7c72cc4a" ON aliyun_contacts_logs USING btree (update_operate_id)`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.name IS '备注名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.username IS '申请人姓名'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.email IS '申请人邮箱'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.phone IS '申请人手机号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.province IS '省份'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.city IS '城市'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.is_default IS '是否默认联系人'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.status IS '启用状态'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.log_id IS '日志序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.id IS '联系人ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.update_user_id IS '更新用户ID'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.update_operate IS '操作类型'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.update_operate_id IS '操作序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.update_req_id IS '请求序号'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN aliyun_contacts_logs.update_at IS '更新时间'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "aliyun_contacts_logs"`);
    await queryRunner.query(`DROP TABLE "aliyun_contacts"`);
  }
}
