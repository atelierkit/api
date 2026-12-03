// 外部依赖
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, In, Repository } from 'typeorm';
// 内部依赖
import { ROLE_PARENT, ROLE_STUDENT, UserService } from '@shared';
import {
  RELATION_ACTIVE,
  RELATION_PARENT,
  RELATION_REVOKED,
  RELATION_SOURCE_ADMIN,
  StudentRelationEntity,
} from './student-relation.entity.js';
import {
  StudentCreateDto,
  StudentRelationCreateDto,
  StudentQueryDto,
  StudentUpdateDto,
} from './student.dto.js';
import { StudentEntity } from './student.entity.js';
import {
  AccessUser,
  canAccessStudent,
  canAdministerStudents,
  isAdmin,
  resolveStudentScope,
  StudentScope,
} from './student.scope.js';

/** 对外暴露的学生视图，注：不返回 `update` 元数据，避免把内部审计字段漏给前端 */
export interface StudentView {
  /** 学生ID */
  id: number;
  /** 姓名 */
  name: string;
  /** 年级 */
  grade: string;
  /** 学生本人的登录账号ID（null 表示由家长代管） */
  accountUserId: number | null;
  /** 创建时间 */
  createdAt: number;
}

/** 对外暴露的关联视图 */
export interface StudentRelationView {
  /** 关联ID */
  id: number;
  /** 账号ID */
  userId: number;
  /** 关系类型 */
  relation: string;
  /** 状态 */
  status: string;
  /** 发起方 */
  source: string;
  /** 生效时间 */
  confirmedAt: number;
}

/**
 * 学生档案与关联服务
 *
 * 两条纪律（对应方案 §4.3）：
 * 1. **所有查询都必须经过 `scopeOf()`** —— 漏一处就是越权漏洞；
 * 2. **越权时抛 404 而不是 403** —— 403 等于告诉对方"这个 ID 存在但你看不到"。
 */
@Injectable()
export class StudentService {
  /**
   * 构造函数
   *
   * @param studentRepository 学生档案存储器
   * @param relationRepository 关联存储器
   * @param userSrv 用户服务（取当前账号的角色）
   */
  constructor(
    @InjectRepository(StudentEntity)
    private readonly studentRepository: Repository<StudentEntity>,
    @InjectRepository(StudentRelationEntity)
    private readonly relationRepository: Repository<StudentRelationEntity>,
    private readonly userSrv: UserService,
  ) {}

  /**
   * 解析当前请求者的可见范围
   *
   * @param userId 当前用户ID
   * @returns 可见范围
   */
  async scopeOf(userId: number): Promise<StudentScope> {
    /** 当前账号 */
    const access = await this.accessUserOf(userId);
    if (isAdmin(access)) {
      return { all: true, studentIds: [] };
    }
    /** 该账号自己的学生档案（可能没有） */
    const own = await this.studentRepository.findOne({
      where: { accountUserId: userId },
      select: { id: true },
    });
    /** 该账号已生效的关联 */
    const relations = await this.relationRepository.find({
      where: { userId, status: RELATION_ACTIVE },
      select: { studentId: true, relation: true },
    });
    return resolveStudentScope(
      access,
      own ? own.id : null,
      relations.map((row) => ({
        studentId: row.studentId,
        relation: row.relation,
      })),
    );
  }

  /**
   * 学生列表（按可见范围过滤）
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 学生视图列表
   */
  async list(userId: number, query: StudentQueryDto): Promise<StudentView[]> {
    /** 可见范围 */
    const scope = await this.scopeOf(userId);
    if (!scope.all && scope.studentIds.length === 0) {
      // 注：`IN ()` 在 PostgreSQL 里是语法错误，空范围必须在这里短路
      return [];
    }
    /** 查询条件 */
    const where: FindOptionsWhere<StudentEntity> = {};
    if (!scope.all) {
      where.id = In(scope.studentIds);
    }
    /** 关键字 */
    const keyword = (query.keyword ?? '').trim();
    if (keyword) {
      // 注：用 ILIKE（PostgreSQL 原生）而不是 `Like`，中文姓名没有大小写问题，但英文名会有
      where.name = ILike(`%${keyword}%`);
    }
    const rows = await this.studentRepository.find({
      where,
      order: { id: 'ASC' },
    });
    return rows.map(toView);
  }

  /**
   * 学生详情
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @returns 学生视图
   */
  async show(userId: number, id: number): Promise<StudentView> {
    /** 可见范围 */
    const scope = await this.scopeOf(userId);
    if (!canAccessStudent(scope, id)) {
      throw new NotFoundException('学生不存在');
    }
    /** 学生档案 */
    const entity = await this.studentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('学生不存在');
    }
    return toView(entity);
  }

  /**
   * 按 ID 直接取学生（**不判权限**）
   *
   * ⚠️ 仅供 **API Key 通道** 使用：Key 已经等价于该学生的身份，
   * 再走一次 `scopeOf()` 判断属于自我循环（Key 通道里根本没有 `userId`）。
   * 浏览器通道一律走 `show(userId, id)`。
   *
   * @param id 学生ID
   * @returns 学生视图，不存在时 null（由调用方决定 404 还是空值）
   */
  async showById(id: number): Promise<StudentView | null> {
    const entity = await this.studentRepository.findOne({ where: { id } });
    return entity ? toView(entity) : null;
  }

  /**
   * 取当前账号自己的学生档案ID
   *
   * 注：不能从 `scopeOf()` 推断 —— 学生的范围是 `[ownId]`，看起来"只有一个"，
   * 但管理员的范围是 `all`（`studentIds` 为空），用范围反推会直接拿到空数组。
   * 这里按 `account_user_id` 精确查一次，语义与用途都明确。
   *
   * @param userId 当前账号ID
   * @returns 学生档案ID
   * @throws ForbiddenException 账号未绑定学生档案时抛出
   */
  async ownStudentIdOf(userId: number): Promise<number> {
    /** 该账号自己的档案 */
    const own = await this.studentRepository.findOne({
      where: { accountUserId: userId },
      select: { id: true },
    });
    if (!own) {
      throw new ForbiddenException('当前账号未绑定学生档案');
    }
    return own.id;
  }

  /**
   * 创建学生档案
   *
   * 注：只有管理员与家长可以建档；学生不能给自己或他人建档（见 `canAdministerStudents`）。
   *
   * @param userId 当前用户ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 新建的学生视图
   */
  async create(
    userId: number,
    values: StudentCreateDto,
    reqId: number,
  ): Promise<StudentView> {
    /** 当前账号 */
    const access = await this.accessUserOf(userId);
    if (!canAdministerStudents(access)) {
      throw new ForbiddenException('无权创建学生档案');
    }
    /** 操作时间 */
    const at = Date.now();
    /** 姓名 */
    const name = values.name.trim();
    /** 年级 */
    const grade = (values.grade ?? '').trim();
    /** 写入结果 */
    const result = await this.studentRepository.insert({
      name,
      grade,
      accountUserId: null,
      createdByUserId: userId,
      create: { userId, at },
      update: { userId, operate: 'create', operateId: 0, reqId, at },
    });
    /** 新建的学生ID */
    const id = Number(result.identifiers[0].id);
    // 家长建完档案必须自动绑定，否则「刚建的学生自己看不见」——
    // 可见范围来自关联表，不会因为「是我建的」就自动包含（见 student.scope.ts）
    if (!isAdmin(access)) {
      await this.relationRepository.insert({
        studentId: id,
        userId,
        relation: RELATION_PARENT,
        status: RELATION_ACTIVE,
        source: RELATION_SOURCE_ADMIN,
        confirmedAt: at,
        revokedAt: 0,
        create: { userId, at },
        update: { userId, operate: 'bind', operateId: 0, reqId, at },
      });
    }
    // 注：不调用 `show()` 复查 —— 可见范围是「先算后查」，刚插入的行还没进关联（管理员除外），
    // 复查会误判成 404。直接用手上的值组装视图。
    return { id, name, grade, accountUserId: null, createdAt: at };
  }

  /**
   * 修改学生档案
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 修改后的学生视图
   */
  async update(
    userId: number,
    id: number,
    values: StudentUpdateDto,
    reqId: number,
  ): Promise<StudentView> {
    /** 当前账号 */
    const access = await this.accessUserOf(userId);
    if (!canAdministerStudents(access)) {
      throw new ForbiddenException('无权修改学生档案');
    }
    /** 可见范围，注：家长只能改自己名下的学生 */
    const scope = await this.scopeOf(userId);
    if (!canAccessStudent(scope, id)) {
      throw new NotFoundException('学生不存在');
    }
    /** 操作时间 */
    const at = Date.now();
    await this.studentRepository.update(
      { id },
      {
        ...(values.name === undefined ? {} : { name: values.name.trim() }),
        ...(values.grade === undefined ? {} : { grade: values.grade.trim() }),
        update: { userId, operate: 'update', operateId: 0, reqId, at },
      },
    );
    return this.show(userId, id);
  }

  /**
   * 绑定登录账号到学生档案（仅管理员）
   *
   * 三条校验：
   * 1. 目标账号必须存在且具备 `student` 角色 —— 把家长账号绑上去不会让它变成学生
   *    （`scopeOf()` 按角色判定），只会制造“这行到底代表谁”的歧义；
   * 2. 一个账号只能绑一份档案（库里有部分唯一索引兜底，这里先给出可读的 409）；
   * 3. 重复绑定同一账号是幂等的，不报错。
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param accountUserId 目标账号ID
   * @param reqId 请求ID
   * @returns 绑定后的学生视图
   * @throws NotFoundException 学生或账号不存在时抛出
   * @throws BadRequestException 账号不是学生角色时抛出
   * @throws ConflictException 账号已绑定其它学生时抛出
   */
  async bindAccount(
    userId: number,
    id: number,
    accountUserId: number,
    reqId: number,
  ): Promise<StudentView> {
    await this.assertAdmin(userId);
    /** 目标学生 */
    const student = await this.studentRepository.findOne({ where: { id } });
    if (!student) {
      throw new NotFoundException('学生不存在');
    }
    if (student.accountUserId === accountUserId) {
      return toView(student);
    }
    /** 目标账号 */
    const account = await this.userSrv.show(accountUserId, 'status');
    if (!account) {
      throw new NotFoundException('账号不存在');
    }
    if (!account.roles?.includes(ROLE_STUDENT)) {
      throw new BadRequestException('该账号不是学生角色');
    }
    /** 已经绑定该账号的档案 */
    const bound = await this.studentRepository.findOne({
      where: { accountUserId },
    });
    if (bound && bound.id !== id) {
      throw new ConflictException('该账号已绑定其它学生');
    }
    /** 操作时间 */
    const at = Date.now();
    try {
      await this.studentRepository.update(
        { id },
        {
          accountUserId,
          update: {
            userId,
            operate: 'bind_account',
            operateId: 0,
            reqId,
            at,
          },
        },
      );
    } catch (error) {
      // 注：并发绑定同一账号时唯一索引会抛 23505；`DbErrorFilter` 只记日志并按 500 返回，
      // 不翻译的话前端只能看到 Internal server error
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('该账号已绑定其它学生');
      }
      throw error;
    }
    return this.show(userId, id);
  }

  /**
   * 解除学生档案的账号绑定（仅管理员）
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param reqId 请求ID
   * @returns 解除后的学生视图
   * @throws NotFoundException 学生不存在时抛出
   */
  async unbindAccount(
    userId: number,
    id: number,
    reqId: number,
  ): Promise<StudentView> {
    await this.assertAdmin(userId);
    /** 目标学生 */
    const student = await this.studentRepository.findOne({ where: { id } });
    if (!student) {
      throw new NotFoundException('学生不存在');
    }
    if (student.accountUserId === null) {
      // 幂等：本来就没绑，直接返回当前数据
      return toView(student);
    }
    await this.studentRepository.update(
      { id },
      {
        accountUserId: null,
        update: {
          userId,
          operate: 'unbind_account',
          operateId: 0,
          reqId,
          at: Date.now(),
        },
      },
    );
    return this.show(userId, id);
  }

  /**
   * 查询某学生的关联账号
   *
   * @param userId 当前用户ID
   * @param studentId 学生ID
   * @returns 关联列表
   */
  async relationsOf(
    userId: number,
    studentId: number,
  ): Promise<StudentRelationView[]> {
    await this.assertAdmin(userId);
    const rows = await this.relationRepository.find({
      where: { studentId },
      order: { id: 'ASC' },
    });
    return rows.map(toRelationView);
  }

  /**
   * 绑定账号到学生
   *
   * 注：首期只允许管理员手工绑定（邀请码流程在 M7）；重复绑定幂等返回既有行。
   *
   * @param userId 当前用户ID
   * @param studentId 学生ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 关联视图
   */
  async bind(
    userId: number,
    studentId: number,
    values: StudentRelationCreateDto,
    reqId: number,
  ): Promise<StudentRelationView> {
    await this.assertAdmin(userId);
    const student = await this.studentRepository.findOne({
      where: { id: studentId },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException('学生不存在');
    }
    /** 目标账号 */
    const target = await this.userSrv.show(values.userId, 'status');
    if (!target) {
      throw new BadRequestException('账号不存在');
    }
    /** 目标账号的角色 */
    const targetRoles: string[] = target.roles ?? [];
    // 注：只认 `parent`。`teacher` 角色在合并方案里不建（§9「明确不做」），
    // 留一个查不到数据的角色只会让「为什么看不到孩子」变成排查题
    if (!targetRoles.includes(ROLE_PARENT)) {
      throw new BadRequestException('只能关联家长账号');
    }
    /** 关系类型 */
    const relation = values.relation ?? RELATION_PARENT;
    /** 既有关系 */
    const exists = await this.relationRepository.findOne({
      where: { studentId, userId: values.userId, relation },
    });
    /** 操作时间 */
    const at = Date.now();
    if (exists) {
      if (exists.status === RELATION_ACTIVE) {
        return toRelationView(exists);
      }
      // 曾经解除过：重新激活同一行，保留历史而不是插新行（唯一索引也不允许重复）
      await this.relationRepository.update(
        { id: exists.id },
        {
          status: RELATION_ACTIVE,
          revokedAt: 0,
          confirmedAt: at,
          update: { userId, operate: 'bind', operateId: 0, reqId, at },
        },
      );
      const revived = await this.relationRepository.findOne({
        where: { id: exists.id },
      });
      if (!revived) {
        throw new NotFoundException('关联不存在');
      }
      return toRelationView(revived);
    }
    /** 写入结果 */
    const result = await this.relationRepository.insert({
      studentId,
      userId: values.userId,
      relation,
      status: RELATION_ACTIVE,
      source: RELATION_SOURCE_ADMIN,
      confirmedAt: at,
      revokedAt: 0,
      create: { userId, at },
      update: { userId, operate: 'bind', operateId: 0, reqId, at },
    });
    const created = await this.relationRepository.findOne({
      where: { id: Number(result.identifiers[0].id) },
    });
    if (!created) {
      throw new NotFoundException('关联不存在');
    }
    return toRelationView(created);
  }

  /**
   * 解除关联
   *
   * 注：置为 `revoked` 而不是删行 —— 「谁曾经看过谁的数据」必须可追溯。
   *
   * @param userId 当前用户ID
   * @param studentId 学生ID
   * @param relationId 关联ID
   * @param reqId 请求ID
   * @returns 是否成功
   */
  async unbind(
    userId: number,
    studentId: number,
    relationId: number,
    reqId: number,
  ): Promise<{ ok: true }> {
    await this.assertAdmin(userId);
    /** 既有关系 */
    const exists = await this.relationRepository.findOne({
      where: { id: relationId, studentId },
    });
    if (!exists) {
      throw new NotFoundException('关联不存在');
    }
    /** 操作时间 */
    const at = Date.now();
    await this.relationRepository.update(
      { id: relationId },
      {
        status: RELATION_REVOKED,
        revokedAt: at,
        update: { userId, operate: 'unbind', operateId: 0, reqId, at },
      },
    );
    return { ok: true };
  }

  /**
   * 取当前账号的判定用形状
   *
   * @param userId 用户ID
   * @returns 判定用用户
   */
  private async accessUserOf(userId: number): Promise<AccessUser> {
    /** 用户 */
    const user = await this.userSrv.show(userId, 'status');
    return { id: userId, roles: user?.roles ?? [] };
  }

  /**
   * 断言管理员
   *
   * @param userId 用户ID
   * @throws ForbiddenException 非管理员时抛出
   */
  private async assertAdmin(userId: number): Promise<void> {
    /** 当前账号 */
    const access = await this.accessUserOf(userId);
    if (!isAdmin(access)) {
      throw new ForbiddenException('仅管理员可操作');
    }
  }
}

/**
 * 实体转视图
 *
 * @param entity 学生实体
 * @returns 学生视图
 */
function toView(entity: StudentEntity): StudentView {
  return {
    id: entity.id,
    name: entity.name,
    grade: entity.grade,
    accountUserId: entity.accountUserId,
    createdAt: entity.create?.at ?? 0,
  };
}

/**
 * 关联实体转视图
 *
 * @param entity 关联实体
 * @returns 关联视图
 */
function toRelationView(entity: StudentRelationEntity): StudentRelationView {
  return {
    id: entity.id,
    userId: entity.userId,
    relation: entity.relation,
    status: entity.status,
    source: entity.source,
    confirmedAt: entity.confirmedAt,
  };
}
