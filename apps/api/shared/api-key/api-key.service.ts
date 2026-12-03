// 外部依赖
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
// 内部依赖
import {
  API_KEY_TOUCH_INTERVAL,
  SCOPE_WQ_WRITE,
  SELF_KEY_MAX,
  SELF_KEY_TTL_MS,
} from './api-key.constant.js';
import { ApiKeyCreateDto } from './api-key.dto.js';
import { ApiKeyEntity } from './api-key.entity.js';
import { generateKey, hashKey, keyPrefixOf } from './api-key.util.js';

/** 对外暴露的 Key 视图，注：**不含明文，也不含 hash** */
export interface ApiKeyView {
  /** Key ID */
  id: number;
  /** 所属学生ID */
  studentId: number;
  /** 可见前缀 */
  keyPrefix: string;
  /** 名称 */
  name: string;
  /** 授权范围 */
  scopes: string[];
  /** 过期时间（0 表示不过期） */
  expiresAt: number;
  /** 撤销时间（0 表示未撤销） */
  revokedAt: number;
  /** 最近使用时间 */
  lastUsedAt: number;
  /** 签发时间 */
  createdAt: number;
}

/** 签发结果，注：`key` 明文只在这里出现一次 */
export interface ApiKeyIssuedView extends ApiKeyView {
  /** 明文 Key */
  key: string;
}

/** 鉴权通过后的身份，注：字段刚好够守卫用，不带 hash 与名称 */
export interface ApiKeyIdentity {
  /** Key ID */
  id: number;
  /** 所属学生ID */
  studentId: number;
  /** 授权范围 */
  scopes: string[];
  /** 最近使用时间，注：供节流判断，不参与鉴权 */
  lastUsedAt: number;
}

/**
 * 学生 API Key 服务
 *
 * 三条纪律：
 * 1. **只存 `sha256`**，明文仅在签发响应里出现一次，列表与日志都不回显；
 * 2. **校验只看 hash + 撤销 + 过期**，不做"前缀匹配"之类的近似判断；
 * 3. `touch` 失败只记 `warn` —— 记不上用量不能把正常请求打成 500。
 */
@Injectable()
export class ApiKeyService {
  /** 日志 */
  private readonly logger = new Logger(ApiKeyService.name);

  /**
   * 构造函数
   *
   * @param keyRepository Key 存储器
   */
  constructor(
    @InjectRepository(ApiKeyEntity)
    private readonly keyRepository: Repository<ApiKeyEntity>,
  ) {}

  /**
   * 为某学生签发一把 Key
   *
   * @param studentId 学生ID，注：存在性由调用方（浏览器通道）先校验
   * @param values 签发参数
   * @param userId 操作账号ID
   * @param reqId 请求ID
   * @returns 含明文 Key 的视图
   */
  async issue(
    studentId: number,
    values: ApiKeyCreateDto,
    userId: number,
    reqId: number,
  ): Promise<ApiKeyIssuedView> {
    /** 明文 Key */
    const key = generateKey();
    /** 授权范围，注：首期只签发写权限，读走浏览器登录 */
    const scopes = [SCOPE_WQ_WRITE];
    /** 名称 */
    const name = (values.name ?? '').trim();
    /** 过期时间，注：0 表示永不过期 */
    const expiresAt = values.expiresAt ?? 0;
    /** 操作时间 */
    const at = Date.now();
    /** 写入结果 */
    const result = await this.keyRepository.insert({
      studentId,
      keyHash: hashKey(key),
      keyPrefix: keyPrefixOf(key),
      name,
      scopes,
      expiresAt,
      revokedAt: 0,
      lastUsedAt: 0,
      create: { userId, at },
      update: { userId, operate: 'create', operateId: 0, reqId, at },
    });
    return {
      id: Number(result.identifiers[0].id),
      studentId,
      key,
      keyPrefix: keyPrefixOf(key),
      name,
      scopes,
      expiresAt,
      revokedAt: 0,
      lastUsedAt: 0,
      createdAt: at,
    };
  }

  /**
   * 学生自助签发一把 Key
   *
   * 与管理员通道的三处差异，都是安全边界而不是偏好：
   * 1. **有效期固定 365 天**，不接受调用方指定 —— 过期策略不该由持登录态的学生自己放宽；
   * 2. **最多 3 把有效 Key** —— 换电脑不必撤销旧的，但也不能无限累积；
   * 3. scope 仍是 `wq:write`，读接口一律走浏览器登录。
   *
   * @param studentId 学生ID，注：由调用方从登录账号映射，不接受请求体
   * @param values 签发参数，注：只用 `name`，`expiresAt` 被忽略
   * @param userId 操作账号ID
   * @param reqId 请求ID
   * @returns 含明文 Key 的视图
   * @throws ConflictException 有效 Key 已达上限时抛出
   */
  async issueSelf(
    studentId: number,
    values: ApiKeyCreateDto,
    userId: number,
    reqId: number,
  ): Promise<ApiKeyIssuedView> {
    /** 当前有效 Key 数 */
    const active = await this.activeCountOf(studentId);
    if (active >= SELF_KEY_MAX) {
      throw new ConflictException(
        `最多同时保留 ${SELF_KEY_MAX} 把有效密钥，请先撤销不用的`,
      );
    }
    // 注：显式构造而不是展开 DTO —— 展开会把 `expiresAt` 一并带进去，
    // 而那正是自助通道要忽略的字段
    return this.issue(
      studentId,
      { name: values.name, expiresAt: Date.now() + SELF_KEY_TTL_MS },
      userId,
      reqId,
    );
  }

  /**
   * 数一个学生当前有效的 Key（未撤销且未过期）
   *
   * 注：不用 `count()` —— "永不过期"是 `expires_at = 0`，与"已过期"是两个条件，
   * 塞进一条 SQL 只能写成 `expires_at = 0 OR expires_at > now`，后续改规则容易漏。
   * 一个学生最多几把 Key，取回来过滤的成本可以忽略。
   *
   * @param studentId 学生ID
   * @returns 有效 Key 数
   */
  private async activeCountOf(studentId: number): Promise<number> {
    /** 未撤销的行 */
    const rows = await this.keyRepository.find({
      where: { studentId, revokedAt: 0 },
      select: { expiresAt: true },
    });
    /** 当前时间 */
    const now = Date.now();
    return rows.filter((row) => row.expiresAt === 0 || row.expiresAt > now)
      .length;
  }

  /**
   * 某学生的 Key 列表
   *
   * @param studentId 学生ID
   * @returns Key 视图列表，注：按签发顺序，便于「最早那把」一眼可见
   */
  async list(studentId: number): Promise<ApiKeyView[]> {
    const rows = await this.keyRepository.find({
      where: { studentId },
      order: { id: 'ASC' },
    });
    return rows.map(toView);
  }

  /**
   * 撤销一把 Key
   *
   * 注：置 `revokedAt` 而不是删行 —— 「谁在什么时候用过哪把 Key」必须可追溯；
   * 重复撤销幂等返回成功，避免桌面端重试时报 404 让用户困惑
   *
   * @param studentId 学生ID
   * @param keyId Key ID
   * @param userId 操作账号ID
   * @param reqId 请求ID
   * @returns 是否成功
   */
  async revoke(
    studentId: number,
    keyId: number,
    userId: number,
    reqId: number,
  ): Promise<{ ok: true }> {
    /** 既有 Key，注：带 `studentId` 条件，防止撤销别人名下的 Key */
    const exists = await this.keyRepository.findOne({
      where: { id: keyId, studentId },
    });
    if (!exists) {
      throw new NotFoundException('密钥不存在');
    }
    if (exists.revokedAt > 0) {
      return { ok: true };
    }
    /** 操作时间 */
    const at = Date.now();
    await this.keyRepository.update(
      { id: keyId },
      {
        revokedAt: at,
        update: { userId, operate: 'revoke', operateId: 0, reqId, at },
      },
    );
    return { ok: true };
  }

  /**
   * 校验明文 Key
   *
   * @param key 收到的原始字符串
   * @returns 身份信息，无效时返回 null（查不到 / 已撤销 / 已过期）
   */
  async verify(key: string): Promise<ApiKeyIdentity | null> {
    /** Key 记录 */
    const record = await this.keyRepository.findOne({
      where: { keyHash: hashKey(key) },
    });
    if (!record) {
      return null;
    }
    // 注：撤销与过期各判各的，`.findOne({ where: { revokedAt: 0 } })` 那种写法
    // 会把"永不过期"（expires_at = 0）和"已过期"混在一个条件里，改起来容易漏
    if (record.revokedAt > 0) {
      return null;
    }
    if (record.expiresAt > 0 && record.expiresAt <= Date.now()) {
      return null;
    }
    return {
      id: record.id,
      studentId: record.studentId,
      scopes: record.scopes ?? [],
      lastUsedAt: record.lastUsedAt,
    };
  }

  /**
   * 更新最近使用时间（节流）
   *
   * 注：不 `await` 调用、失败只记 `warn` —— 记不上用量不能把正常请求打成 500；
   * 节流 60 秒，否则每个请求都是一次 UPDATE
   *
   * @param id Key ID
   * @param lastUsedAt 库里读到的最近使用时间，注：为 0 表示从未用过，直接写
   * @returns 是否真的写了库
   */
  async touch(id: number, lastUsedAt: number): Promise<boolean> {
    /** 当前时间 */
    const now = Date.now();
    if (lastUsedAt > 0 && now - lastUsedAt < API_KEY_TOUCH_INTERVAL) {
      return false;
    }
    try {
      // 注：用 `update({ id })` 而不是 `upsert` —— upsert 会连带覆盖其它列，
      // 一次"记用量"就把 scopes / expires_at 冲掉
      await this.keyRepository.update({ id }, { lastUsedAt: now });
      return true;
    } catch (error) {
      this.logger.warn(`更新密钥 ${id} 的最近使用时间失败：${String(error)}`);
      return false;
    }
  }
}

/**
 * 实体转视图
 *
 * @param entity Key 实体
 * @returns Key 视图
 */
function toView(entity: ApiKeyEntity): ApiKeyView {
  return {
    id: entity.id,
    studentId: entity.studentId,
    keyPrefix: entity.keyPrefix,
    name: entity.name,
    scopes: entity.scopes ?? [],
    expiresAt: entity.expiresAt,
    revokedAt: entity.revokedAt,
    lastUsedAt: entity.lastUsedAt,
    createdAt: entity.create?.at ?? 0,
  };
}
