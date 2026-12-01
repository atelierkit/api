// 外部依赖
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, Repository } from 'typeorm';
// 内部依赖
import {
  KnowledgePointCreateDto,
  KnowledgePointQueryDto,
  KnowledgePointUpdateDto,
} from './knowledge-point.dto.js';
import { KnowledgePointEntity } from './knowledge-point.entity.js';

/** 默认每页条数 */
const DEFAULT_PAGE_SIZE = 20;
/** 每页条数上限，注：与其它列表保持一致 */
const MAX_PAGE_SIZE = 100;

/** PostgreSQL 唯一约束冲突的错误码 */
const PG_UNIQUE_VIOLATION = '23505';

/** 对外暴露的知识点视图 */
export interface KnowledgePointView {
  /** 编码 */
  id: string;
  /** 显示名 */
  name: string;
  /** 学科 */
  subject: string;
  /** 年级 */
  grade: string;
  /** 别名 */
  aliases: string[];
  /** 排序 */
  sort: number;
  /** 启用状态 */
  status: boolean;
  /** 创建者账号ID */
  createdByUserId: number;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 更新时间（毫秒） */
  updatedAt: number;
}

/** 实体转视图 */
function toView(entity: KnowledgePointEntity): KnowledgePointView {
  return {
    id: entity.id,
    name: entity.name,
    subject: entity.subject,
    grade: entity.grade,
    aliases: entity.aliases,
    sort: entity.sort,
    status: entity.status,
    createdByUserId: entity.createdByUserId,
    createdAt: entity.create?.at ?? 0,
    updatedAt: entity.update?.at ?? 0,
  };
}

/**
 * 知识点服务（扁平共享词表）
 *
 * 三条纪律：
 * 1. **词表是共享的**：没有学生维度，也没有"谁的知识点"—— 一道题的 `node_ids`
 *    引用的是全局编码，因此这里不需要 `scopeOf()`，越权的入口只剩"谁能改"（角色门禁）；
 * 2. **不删行**：题目里的编码是长期引用，删掉会让历史题目悬空。下线用 `status = false`；
 * 3. **唯一冲突要转成人话**：`DbErrorFilter` 只把 PG 异常记日志并按 500 返回，
 *    直接让 `23505` 冒出去，前端只会看到「Internal server error」。
 *    先查重给出具体原因，再兜住并发窗口里漏过来的 `23505`。
 */
@Injectable()
export class KnowledgePointService {
  /**
   * 构造函数
   *
   * @param pointRepository 知识点存储器
   */
  constructor(
    @InjectRepository(KnowledgePointEntity)
    private readonly pointRepository: Repository<KnowledgePointEntity>,
  ) {}

  /**
   * 知识点列表（服务端分页）
   *
   * @param query 查询条件
   * @returns 总条数与当前页数据
   */
  async list(
    query: KnowledgePointQueryDto,
  ): Promise<{ total: number; data: KnowledgePointView[] }> {
    /** 查询条件 */
    const where: FindOptionsWhere<KnowledgePointEntity> = {};
    const subject = (query.subject ?? '').trim();
    if (subject) {
      where.subject = subject;
    }
    if (query.status !== undefined) {
      where.status = query.status;
    }
    const keyword = (query.keyword ?? '').trim();
    if (keyword) {
      // 注：只搜显示名。别名是给 agent 做精确映射用的，不是给人搜的 ——
      // 把别名也放进模糊搜索，会让"搜一个词出来一堆看起来不相关的知识点"
      where.name = ILike(`%${keyword}%`);
    }
    /** 页参数 */
    const pi = query.pi && query.pi > 0 ? query.pi : 1;
    const ps =
      query.ps && query.ps > 0
        ? Math.min(query.ps, MAX_PAGE_SIZE)
        : DEFAULT_PAGE_SIZE;

    /** 当前页数据与总条数 */
    const [rows, total] = await this.pointRepository.findAndCount({
      where,
      order: { sort: 'ASC', id: 'ASC' },
      skip: (pi - 1) * ps,
      take: ps,
    });
    return { total, data: rows.map(toView) };
  }

  /**
   * 新建知识点
   *
   * @param userId 当前用户ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 知识点视图
   * @throws ConflictException 编码或「学科 + 名称」重复时抛出
   */
  async create(
    userId: number,
    values: KnowledgePointCreateDto,
    reqId: number,
  ): Promise<KnowledgePointView> {
    /** 编码是否已占用 */
    const sameId = await this.pointRepository.existsBy({ id: values.id });
    if (sameId) {
      throw new ConflictException('知识点编码已存在');
    }
    /** 同科同名是否已存在 */
    await this.assertNameFree(values.subject ?? '', values.name, null);
    /** 操作时间 */
    const at = Date.now();
    try {
      await this.pointRepository.insert({
        id: values.id,
        name: values.name,
        subject: values.subject ?? '',
        grade: values.grade ?? '',
        aliases: values.aliases ?? [],
        sort: values.sort ?? 0,
        status: true,
        createdByUserId: userId,
        create: { userId, at },
        update: { userId, operate: 'create', operateId: 0, reqId, at },
      });
    } catch (error) {
      // 注：查重与写入之间的窗口里可能有人抢先插入，把唯一冲突翻译成同一句话
      this.rethrowConflict(error);
      throw error;
    }
    return this.show(values.id);
  }

  /**
   * 修改知识点
   *
   * @param userId 当前用户ID
   * @param id 知识点编码
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 知识点视图
   * @throws NotFoundException 知识点不存在时抛出
   * @throws ConflictException 改动后与同科其它知识点重名时抛出
   */
  async update(
    userId: number,
    id: string,
    values: KnowledgePointUpdateDto,
    reqId: number,
  ): Promise<KnowledgePointView> {
    /** 现有知识点 */
    const entity = await this.pointRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('知识点不存在');
    }
    /** 同科同名检查，注：排除自己 */
    if (values.name !== undefined || values.subject !== undefined) {
      await this.assertNameFree(
        values.subject ?? entity.subject,
        values.name ?? entity.name,
        id,
      );
    }
    /** 操作时间 */
    const at = Date.now();
    /** 写库结果 */
    let affected: number | undefined;
    try {
      const result = await this.pointRepository.update(
        { id },
        {
          ...(values.name === undefined ? {} : { name: values.name }),
          ...(values.subject === undefined ? {} : { subject: values.subject }),
          ...(values.grade === undefined ? {} : { grade: values.grade }),
          ...(values.aliases === undefined ? {} : { aliases: values.aliases }),
          ...(values.sort === undefined ? {} : { sort: values.sort }),
          ...(values.status === undefined ? {} : { status: values.status }),
          update: { userId, operate: 'update', operateId: 0, reqId, at },
        },
      );
      affected = result.affected;
    } catch (error) {
      this.rethrowConflict(error);
      throw error;
    }
    if (!affected) {
      throw new NotFoundException('知识点不存在');
    }
    return this.show(id);
  }

  /**
   * 按编码取知识点
   *
   * @param id 知识点编码
   * @returns 知识点视图
   * @throws NotFoundException 不存在时抛出
   */
  async show(id: string): Promise<KnowledgePointView> {
    /** 知识点 */
    const entity = await this.pointRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('知识点不存在');
    }
    return toView(entity);
  }

  /**
   * 校验「同一学科下名称唯一」
   *
   * @param subject 学科
   * @param name 名称
   * @param excludeId 需要排除的知识点编码（改自己时排除自己）
   * @returns 无冲突时正常返回
   * @throws ConflictException 已存在同名知识点时抛出
   */
  private async assertNameFree(
    subject: string,
    name: string,
    excludeId: string | null,
  ): Promise<void> {
    /** 同名知识点是否存在（不区分是不是自己） */
    const exists = await this.pointRepository.existsBy({ subject, name });
    if (!exists) {
      return;
    }
    if (excludeId !== null) {
      /** 命中的是否正是自己 */
      const same = await this.pointRepository.existsBy({
        subject,
        name,
        id: excludeId,
      });
      if (same) {
        return;
      }
    }
    throw new ConflictException('同一学科下已有同名知识点');
  }

  /**
   * 把唯一约束冲突翻译成 409
   *
   * @param error 捕获到的异常
   * @throws ConflictException 驱动错误码为 23505 时抛出
   */
  private rethrowConflict(error: unknown): void {
    /** 驱动层错误码 */
    const code = (error as { driverError?: { code?: string } }).driverError
      ?.code;
    if (code === PG_UNIQUE_VIOLATION) {
      throw new ConflictException('知识点编码或名称已存在');
    }
  }
}
