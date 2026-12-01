// 外部依赖
import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * 基线迁移：`atelier` 库的现有结构（25 张表）
 *
 * 来源：`pg_dump --schema-only atelier`（2026-12-01，PG 18.6）。
 * **不是手写的** —— 这个库的 25 张表由 `synchronize` 时代逐步长出，还有两条
 * `synchronize` 生成不了的部分唯一索引（`IDX_sync_runs_plan` / `IDX_sync_runs_active`），
 * 手写 baseline 必然与真库有出入，而差异只会在换新库或加列时暴露。
 *
 * 使用口径（**只跑一次、且只对空库**）：
 * 1. **新库**（本地开发 / CI）：`yarn migration:run` 会从本文件开始把库建全；
 * 2. **现有生产库**：结构已经在，**不要跑它** —— 在 `migrations` 表里登记一行
 *    `timestamp = 1796120000000` / `name = 'Baseline1796120000000'`，告诉迁移器"这条已执行"，
 *    之后的迁移才会从 2 号开始正常叠加。
 *
 * 幂等性说明：所有 `CREATE` 都带 `IF NOT EXISTS`，加约束前用 `pg_constraint` 探一次；
 * 但 `ALTER TABLE ... ALTER COLUMN ... SET DEFAULT` 这类语句本身幂等，故未再做包装。
 *
 * 回滚：**不支持**。它描述的是"已经在生产跑了几年的结构"，`down` 里删表等于删数据。
 */
export class Baseline1796120000000 implements MigrationInterface {
  name = 'Baseline1796120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- adjust_factors ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS adjust_factors ( code text NOT NULL, operate_date date NOT NULL, back_factor numeric(20,10) NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_299acc8c191728b34b5c45ca7c7') THEN
        ALTER TABLE adjust_factors ADD CONSTRAINT "PK_299acc8c191728b34b5c45ca7c7" PRIMARY KEY (code, operate_date);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_adjust_factors_date" ON adjust_factors USING btree (operate_date, code)`);

    // ---- bars ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS bars ( code text NOT NULL, date date NOT NULL, open numeric(20,6), high numeric(20,6), low numeric(20,6), close numeric(20,6), pre_close numeric(20,6), volume bigint DEFAULT '0'::bigint NOT NULL, amount numeric(20,6), turnover_rate numeric(20,6), change_percent numeric(20,6), pe_ttm numeric(20,6), pb_mrq numeric(20,6), ps_ttm numeric(20,6), pcf_ncf_ttm numeric(20,6), trade_status text DEFAULT 'Unknown'::text NOT NULL, is_st boolean DEFAULT false NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_6a2e7205b607e8ef89d44ed3f3a') THEN
        ALTER TABLE bars ADD CONSTRAINT "PK_6a2e7205b607e8ef89d44ed3f3a" PRIMARY KEY (code, date);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_bars_date_code" ON bars USING btree (date, code)`);

    // ---- cloud_keys ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS cloud_keys ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, provider text NOT NULL, key text NOT NULL, secret text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT '0'::bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS cloud_keys_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE cloud_keys_id_seq OWNED BY cloud_keys.id`);
    await queryRunner.query(`ALTER TABLE cloud_keys ALTER COLUMN id SET DEFAULT nextval('cloud_keys_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_ed0e8c10810b824a851c4c67d8f') THEN
        ALTER TABLE cloud_keys ADD CONSTRAINT "PK_ed0e8c10810b824a851c4c67d8f" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_3ec93c84f77b128fc20fb5e4de" ON cloud_keys USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.name IS '密钥名称'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.description IS '密钥说明'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.provider IS '云服务商'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.key IS 'key'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.secret IS 'KeySecret'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.id IS '密钥ID'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.create_user_id IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys.create_at IS '创建时间'`);

    // ---- cloud_keys_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS cloud_keys_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, provider text NOT NULL, key text NOT NULL, secret text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS cloud_keys_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE cloud_keys_logs_log_id_seq OWNED BY cloud_keys_logs.log_id`);
    await queryRunner.query(`ALTER TABLE cloud_keys_logs ALTER COLUMN log_id SET DEFAULT nextval('cloud_keys_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_4d2870be3338b108d51e900909d') THEN
        ALTER TABLE cloud_keys_logs ADD CONSTRAINT "PK_4d2870be3338b108d51e900909d" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_15a240fb41451e306c085b5d51" ON cloud_keys_logs USING btree (update_operate_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_b762274fe0671590377ad17147" ON cloud_keys_logs USING btree (id)`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.name IS '密钥名称'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.description IS '密钥说明'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.provider IS '云服务商'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.key IS 'key'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.secret IS 'KeySecret'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.id IS '密钥ID'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN cloud_keys_logs.log_id IS '日志序号'`);

    // ---- data_coverage ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS data_coverage ( scope text NOT NULL, dataset text NOT NULL, parameters text DEFAULT ''::text NOT NULL, last_date date, record_count bigint DEFAULT '0'::bigint NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_8e24180beb4c69664a9c9a5d2b4') THEN
        ALTER TABLE data_coverage ADD CONSTRAINT "PK_8e24180beb4c69664a9c9a5d2b4" PRIMARY KEY (scope, dataset, parameters);
      END IF;
    END $$`);

    // ---- dockers ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS dockers ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, endpoint text DEFAULT ''::text NOT NULL, tls boolean DEFAULT false NOT NULL, ca text DEFAULT ''::text NOT NULL, cert text DEFAULT ''::text NOT NULL, key text DEFAULT ''::text NOT NULL, verify boolean DEFAULT true NOT NULL, api_version text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT 0 NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS dockers_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE dockers_id_seq OWNED BY dockers.id`);
    await queryRunner.query(`ALTER TABLE dockers ALTER COLUMN id SET DEFAULT nextval('dockers_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_dockers') THEN
        ALTER TABLE dockers ADD CONSTRAINT "PK_dockers" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_dockers_update_operate_id" ON dockers USING btree (update_operate_id)`);

    // ---- dockers_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS dockers_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, endpoint text DEFAULT ''::text NOT NULL, tls boolean DEFAULT false NOT NULL, ca text DEFAULT ''::text NOT NULL, cert text DEFAULT ''::text NOT NULL, key text DEFAULT ''::text NOT NULL, verify boolean DEFAULT true NOT NULL, api_version text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS dockers_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE dockers_logs_log_id_seq OWNED BY dockers_logs.log_id`);
    await queryRunner.query(`ALTER TABLE dockers_logs ALTER COLUMN log_id SET DEFAULT nextval('dockers_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_dockers_logs') THEN
        ALTER TABLE dockers_logs ADD CONSTRAINT "PK_dockers_logs" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_dockers_logs_id" ON dockers_logs USING btree (id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_dockers_logs_update_operate_id" ON dockers_logs USING btree (update_operate_id)`);

    // ---- kongs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS kongs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, url text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT '0'::bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS kongs_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE kongs_id_seq OWNED BY kongs.id`);
    await queryRunner.query(`ALTER TABLE kongs ALTER COLUMN id SET DEFAULT nextval('kongs_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_63e0e8c620bf25a5f1886cadf0e') THEN
        ALTER TABLE kongs ADD CONSTRAINT "PK_63e0e8c620bf25a5f1886cadf0e" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_e4e851db8ab44380d1fd8a13f3" ON kongs USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.name IS '实例名称'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.description IS '实例说明'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.url IS '接口地址'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.id IS '实例ID'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.create_user_id IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs.create_at IS '创建时间'`);

    // ---- kongs_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS kongs_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, url text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS kongs_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE kongs_logs_log_id_seq OWNED BY kongs_logs.log_id`);
    await queryRunner.query(`ALTER TABLE kongs_logs ALTER COLUMN log_id SET DEFAULT nextval('kongs_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_67e5e61c632a5c178b85dc129a8') THEN
        ALTER TABLE kongs_logs ADD CONSTRAINT "PK_67e5e61c632a5c178b85dc129a8" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_c265e38f04f10de8052636d6fd" ON kongs_logs USING btree (update_operate_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_d3ff85466b962e2187cf2fc6c4" ON kongs_logs USING btree (id)`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.name IS '实例名称'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.description IS '实例说明'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.url IS '接口地址'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.id IS '实例ID'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN kongs_logs.log_id IS '日志序号'`);

    // ---- kubernetes ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS kubernetes ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, endpoint text DEFAULT ''::text NOT NULL, token text DEFAULT ''::text NOT NULL, ca text DEFAULT ''::text NOT NULL, cert text DEFAULT ''::text NOT NULL, key text DEFAULT ''::text NOT NULL, verify boolean DEFAULT true NOT NULL, namespace text DEFAULT 'default'::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT 0 NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS kubernetes_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE kubernetes_id_seq OWNED BY kubernetes.id`);
    await queryRunner.query(`ALTER TABLE kubernetes ALTER COLUMN id SET DEFAULT nextval('kubernetes_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_kubernetes') THEN
        ALTER TABLE kubernetes ADD CONSTRAINT "PK_kubernetes" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_kubernetes_update_operate_id" ON kubernetes USING btree (update_operate_id)`);

    // ---- kubernetes_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS kubernetes_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, endpoint text DEFAULT ''::text NOT NULL, token text DEFAULT ''::text NOT NULL, ca text DEFAULT ''::text NOT NULL, cert text DEFAULT ''::text NOT NULL, key text DEFAULT ''::text NOT NULL, verify boolean DEFAULT true NOT NULL, namespace text DEFAULT 'default'::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS kubernetes_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE kubernetes_logs_log_id_seq OWNED BY kubernetes_logs.log_id`);
    await queryRunner.query(`ALTER TABLE kubernetes_logs ALTER COLUMN log_id SET DEFAULT nextval('kubernetes_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_kubernetes_logs') THEN
        ALTER TABLE kubernetes_logs ADD CONSTRAINT "PK_kubernetes_logs" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_kubernetes_logs_id" ON kubernetes_logs USING btree (id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_kubernetes_logs_update_operate_id" ON kubernetes_logs USING btree (update_operate_id)`);

    // ---- operates ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS operates ( id bigint NOT NULL, name text NOT NULL, operate text NOT NULL, user_id integer DEFAULT 0 NOT NULL, remark text DEFAULT ''::text NOT NULL, at bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS operates_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE operates_id_seq OWNED BY operates.id`);
    await queryRunner.query(`ALTER TABLE operates ALTER COLUMN id SET DEFAULT nextval('operates_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_ab40f43ec9eb6e3fbfa50ba2a92') THEN
        ALTER TABLE operates ADD CONSTRAINT "PK_ab40f43ec9eb6e3fbfa50ba2a92" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_operates_at ON operates USING btree (at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_operates_name ON operates USING btree (name)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_operates_operate ON operates USING btree (operate)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_operates_user_id ON operates USING btree (user_id)`);
    await queryRunner.query(`COMMENT ON COLUMN operates.id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN operates.name IS '操作对象'`);
    await queryRunner.query(`COMMENT ON COLUMN operates.operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN operates.user_id IS '操作用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN operates.remark IS '操作备注'`);
    await queryRunner.query(`COMMENT ON COLUMN operates.at IS '操作时间'`);

    // ---- remotes ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS remotes ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, host text DEFAULT ''::text NOT NULL, port integer DEFAULT 22 NOT NULL, auth_type text DEFAULT 'password'::text NOT NULL, username text DEFAULT ''::text NOT NULL, password text DEFAULT ''::text NOT NULL, private_key text DEFAULT ''::text NOT NULL, passphrase text DEFAULT ''::text NOT NULL, charset text DEFAULT 'utf-8'::text NOT NULL, fingerprint text DEFAULT ''::text NOT NULL, root_path text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT 0 NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS remotes_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE remotes_id_seq OWNED BY remotes.id`);
    await queryRunner.query(`ALTER TABLE remotes ALTER COLUMN id SET DEFAULT nextval('remotes_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_remotes') THEN
        ALTER TABLE remotes ADD CONSTRAINT "PK_remotes" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_remotes_update_operate_id" ON remotes USING btree (update_operate_id)`);

    // ---- remotes_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS remotes_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, host text DEFAULT ''::text NOT NULL, port integer DEFAULT 22 NOT NULL, auth_type text DEFAULT 'password'::text NOT NULL, username text DEFAULT ''::text NOT NULL, password text DEFAULT ''::text NOT NULL, private_key text DEFAULT ''::text NOT NULL, passphrase text DEFAULT ''::text NOT NULL, charset text DEFAULT 'utf-8'::text NOT NULL, fingerprint text DEFAULT ''::text NOT NULL, root_path text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, id integer NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT 0 NOT NULL, update_req_id bigint DEFAULT 0 NOT NULL, update_at bigint DEFAULT 0 NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS remotes_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE remotes_logs_log_id_seq OWNED BY remotes_logs.log_id`);
    await queryRunner.query(`ALTER TABLE remotes_logs ALTER COLUMN log_id SET DEFAULT nextval('remotes_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_remotes_logs') THEN
        ALTER TABLE remotes_logs ADD CONSTRAINT "PK_remotes_logs" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_remotes_logs_id" ON remotes_logs USING btree (id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_remotes_logs_update_operate_id" ON remotes_logs USING btree (update_operate_id)`);

    // ---- req_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS req_logs ( req_id bigint NOT NULL, user_id integer DEFAULT 0 NOT NULL, url text NOT NULL, controller text NOT NULL, action text NOT NULL, status integer DEFAULT 200 NOT NULL, client_ip inet NOT NULL, server_ip inet NOT NULL, start_at bigint DEFAULT '0'::bigint NOT NULL, end_at bigint DEFAULT '0'::bigint NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_a26ac323dd7a1d7b85f7042c475') THEN
        ALTER TABLE req_logs ADD CONSTRAINT "PK_a26ac323dd7a1d7b85f7042c475" PRIMARY KEY (req_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_req_logs_start_at ON req_logs USING btree (start_at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_req_logs_status ON req_logs USING btree (status)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_req_logs_user_id ON req_logs USING btree (user_id)`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.req_id IS '请求ID'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.user_id IS '请求用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.url IS '请求路径'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.controller IS '控制器'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.action IS '方法名'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.status IS '响应状态码'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.client_ip IS '客户端IP'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.server_ip IS '服务器IP'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.start_at IS '请求到达时间'`);
    await queryRunner.query(`COMMENT ON COLUMN req_logs.end_at IS '响应完成时间'`);

    // ---- roles ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS roles ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, sort integer DEFAULT 0 NOT NULL, status boolean DEFAULT true NOT NULL, id text NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT '0'::bigint NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_c1433d71a4838793a49dcad46ab') THEN
        ALTER TABLE roles ADD CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_9c5671af84f8931beaa2452b4d" ON roles USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN roles.name IS '名称'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.description IS '描述'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.sort IS '排序'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.status IS '状态'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.id IS 'id'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.create_user_id IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN roles.create_at IS '创建时间'`);

    // ---- roles_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS roles_logs ( name text DEFAULT ''::text NOT NULL, description text DEFAULT ''::text NOT NULL, sort integer DEFAULT 0 NOT NULL, status boolean DEFAULT true NOT NULL, id text NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS roles_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE roles_logs_log_id_seq OWNED BY roles_logs.log_id`);
    await queryRunner.query(`ALTER TABLE roles_logs ALTER COLUMN log_id SET DEFAULT nextval('roles_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_ea308e732b8af104c2257d28adb') THEN
        ALTER TABLE roles_logs ADD CONSTRAINT "PK_ea308e732b8af104c2257d28adb" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_58fa747b67b9c4ddfbed668660" ON roles_logs USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.name IS '名称'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.description IS '描述'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.sort IS '排序'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.status IS '状态'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.id IS 'id'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN roles_logs.log_id IS '日志序号'`);

    // ---- securities ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS securities ( code text NOT NULL, name text NOT NULL, type text NOT NULL, market text NOT NULL, list_date date, delist_date date, status text NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_ba12a7010e37863f6bc696010e1') THEN
        ALTER TABLE securities ADD CONSTRAINT "PK_ba12a7010e37863f6bc696010e1" PRIMARY KEY (code);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ix_securities_market_type ON securities USING btree (market, type)`);

    // ---- settings ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS settings ( status boolean DEFAULT true NOT NULL, value json NOT NULL, code text NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT '0'::bigint NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_9095413701e40a531bc49fc0b8e') THEN
        ALTER TABLE settings ADD CONSTRAINT "PK_9095413701e40a531bc49fc0b8e" PRIMARY KEY (code);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_4b303c2b9ef32aa80d5c392bbb" ON settings USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN settings.status IS '状态'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.value IS '值'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.code IS '配置编码'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.create_user_id IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN settings.create_at IS '创建时间'`);

    // ---- settings_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS settings_logs ( status boolean DEFAULT true NOT NULL, value json NOT NULL, code text NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS settings_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE settings_logs_log_id_seq OWNED BY settings_logs.log_id`);
    await queryRunner.query(`ALTER TABLE settings_logs ALTER COLUMN log_id SET DEFAULT nextval('settings_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_ed3e7cf66c85f53a528197e48ea') THEN
        ALTER TABLE settings_logs ADD CONSTRAINT "PK_ed3e7cf66c85f53a528197e48ea" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_55898c36e3189d51d412895f74" ON settings_logs USING btree (update_operate_id)`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.status IS '状态'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.value IS '值'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.code IS '配置编码'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN settings_logs.log_id IS '日志序号'`);

    // ---- sync_runs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS sync_runs ( id bigint NOT NULL, task_id bigint NOT NULL, target text NOT NULL, code text DEFAULT ''::text NOT NULL, state smallint DEFAULT '1'::smallint NOT NULL, source text DEFAULT 'manual'::text NOT NULL, plan_date text DEFAULT ''::text NOT NULL, from_date date, to_date date, done bigint DEFAULT '0'::bigint NOT NULL, total bigint DEFAULT '0'::bigint NOT NULL, rows_written bigint DEFAULT '0'::bigint NOT NULL, stage text DEFAULT ''::text NOT NULL, message text, attempts integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, started_at timestamp with time zone, finished_at timestamp with time zone, progress_at timestamp with time zone )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS sync_runs_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE sync_runs_id_seq OWNED BY sync_runs.id`);
    await queryRunner.query(`ALTER TABLE sync_runs ALTER COLUMN id SET DEFAULT nextval('sync_runs_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_adf13fff41a683b3b991fb90b11') THEN
        ALTER TABLE sync_runs ADD CONSTRAINT "PK_adf13fff41a683b3b991fb90b11" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_sync_runs_active" ON sync_runs USING btree (task_id) WHERE (state = ANY (ARRAY[1, 2]))`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_sync_runs_plan" ON sync_runs USING btree (task_id, plan_date) WHERE (plan_date <> ''::text)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_sync_runs_state_id" ON sync_runs USING btree (state, id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_sync_runs_task" ON sync_runs USING btree (task_id, id)`);

    // ---- sync_tasks ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS sync_tasks ( id bigint NOT NULL, target text NOT NULL, code text DEFAULT ''::text NOT NULL, enabled boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS sync_tasks_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE sync_tasks_id_seq OWNED BY sync_tasks.id`);
    await queryRunner.query(`ALTER TABLE sync_tasks ALTER COLUMN id SET DEFAULT nextval('sync_tasks_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_54236c42c5d95b3fa89b9efa926') THEN
        ALTER TABLE sync_tasks ADD CONSTRAINT "PK_54236c42c5d95b3fa89b9efa926" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_sync_tasks_target_code ON sync_tasks USING btree (target, code)`);

    // ---- trade_calendar ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS trade_calendar ( calendar_date date NOT NULL, is_open boolean NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL )`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_9ef7295ab220c133e97cfaf2646') THEN
        ALTER TABLE trade_calendar ADD CONSTRAINT "PK_9ef7295ab220c133e97cfaf2646" PRIMARY KEY (calendar_date);
      END IF;
    END $$`);

    // ---- users ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS users ( username text DEFAULT ''::text NOT NULL, name text DEFAULT ''::text NOT NULL, avatar text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, roles text[] DEFAULT '{}'::text[] NOT NULL, id integer NOT NULL, email text, password text DEFAULT ''::text NOT NULL, password_at bigint DEFAULT '0'::bigint NOT NULL, token_valid integer DEFAULT 1440 NOT NULL, login_times integer DEFAULT 0 NOT NULL, first_login_at bigint DEFAULT '0'::bigint NOT NULL, last_login_ip inet DEFAULT '127.0.0.1'::inet NOT NULL, last_login_at bigint DEFAULT '0'::bigint NOT NULL, last_session_at bigint DEFAULT '0'::bigint NOT NULL, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, create_user_id integer NOT NULL, create_at bigint DEFAULT '0'::bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS users_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE users_id_seq OWNED BY users.id`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN id SET DEFAULT nextval('users_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_a3ffb1c0c8416b9fc6f907b7433') THEN
        ALTER TABLE users ADD CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY (id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_97672ac88f789774dd47f7c8be" ON users USING btree (email)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_a8d67fa2d933747c9a13c4be08" ON users USING btree (update_operate_id)`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users USING btree (username)`);
    await queryRunner.query(`COMMENT ON COLUMN users.username IS '登录用户名'`);
    await queryRunner.query(`COMMENT ON COLUMN users.name IS '昵称'`);
    await queryRunner.query(`COMMENT ON COLUMN users.avatar IS '头像URL'`);
    await queryRunner.query(`COMMENT ON COLUMN users.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN users.roles IS '用户授权角色'`);
    await queryRunner.query(`COMMENT ON COLUMN users.id IS '用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN users.email IS '电子邮箱'`);
    await queryRunner.query(`COMMENT ON COLUMN users.password IS '密码哈希'`);
    await queryRunner.query(`COMMENT ON COLUMN users.password_at IS '密码最后修改时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users.token_valid IS '令牌有效期（分钟），0表示长期有效'`);
    await queryRunner.query(`COMMENT ON COLUMN users.login_times IS '登录次数'`);
    await queryRunner.query(`COMMENT ON COLUMN users.first_login_at IS '首次登录时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users.last_login_ip IS '最后登录IP'`);
    await queryRunner.query(`COMMENT ON COLUMN users.last_login_at IS '最后登录时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users.last_session_at IS '最后会话时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN users.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN users.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN users.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN users.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users.create_user_id IS '创建用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN users.create_at IS '创建时间'`);

    // ---- users_logs ----
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS users_logs ( username text DEFAULT ''::text NOT NULL, name text DEFAULT ''::text NOT NULL, avatar text DEFAULT ''::text NOT NULL, status boolean DEFAULT true NOT NULL, roles text[] DEFAULT '{}'::text[] NOT NULL, id integer NOT NULL, email text, update_user_id integer NOT NULL, update_operate text NOT NULL, update_operate_id bigint DEFAULT '0'::bigint NOT NULL, update_req_id bigint DEFAULT '0'::bigint NOT NULL, update_at bigint DEFAULT '0'::bigint NOT NULL, log_id bigint NOT NULL )`);
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS users_logs_log_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await queryRunner.query(`ALTER SEQUENCE users_logs_log_id_seq OWNED BY users_logs.log_id`);
    await queryRunner.query(`ALTER TABLE users_logs ALTER COLUMN log_id SET DEFAULT nextval('users_logs_log_id_seq'::regclass)`);
    // 注：用 pg_constraint 探一下再加，重复执行不会因「约束已存在」而中断
    await queryRunner.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_82e1f44f081563b780e92eb2454') THEN
        ALTER TABLE users_logs ADD CONSTRAINT "PK_82e1f44f081563b780e92eb2454" PRIMARY KEY (log_id);
      END IF;
    END $$`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_26f7fc1584aa1b02e4024bd7a7" ON users_logs USING btree (update_operate_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_d9d01138a8557ea3e86c8290df" ON users_logs USING btree (id)`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.username IS '登录用户名'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.name IS '昵称'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.avatar IS '头像URL'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.status IS '启用状态'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.roles IS '用户授权角色'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.id IS '用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.email IS '电子邮箱'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.update_user_id IS '更新用户ID'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.update_operate IS '操作类型'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.update_operate_id IS '操作序号'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.update_req_id IS '请求序号'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.update_at IS '更新时间'`);
    await queryRunner.query(`COMMENT ON COLUMN users_logs.log_id IS '日志序号'`);  }

  /**
   * 不支持回滚
   *
   * 注：这里**故意抛错**而不是删表。基线的语义是"记录既有结构"，
   * 回滚它等于把生产的 25 张表连数据一起删掉；真要重置库，请重建数据库后再 `migration:run`。
   */
  public async down(_queryRunner: QueryRunner): Promise<void> {
    throw new Error('基线迁移不支持回滚，请重建数据库后重新执行 migration:run');
  }
}
