// 外部依赖
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
// 内部依赖
import {
  Allow,
  ReqId,
  ROLE_ADMIN,
  ROLE_PARENT,
  ROLE_STUDENT,
  UserId,
} from '@shared';
import {
  StudentAccountDto,
  StudentCreateDto,
  StudentQueryDto,
  StudentRelationCreateDto,
  StudentUpdateDto,
} from './student.dto.js';
import { StudentService } from './student.service.js';

/**
 * 学生档案与家长关联
 *
 * 注 1：登录鉴权由全局 `TokenGuard` 完成，`@Allow` 只做角色门禁；
 * **真正的数据隔离在 `StudentService.scopeOf()` 里**，不在这里 —— 前端与角色门禁都不防越权。
 * 注 2：首期没有 DELETE `/student/:id`：错题表还没建，级联策略（软删 / 连带删错题）需要等 M3 一起定，
 * 现在提供一个删了就不可恢复的接口只会埋雷。
 */
@Controller('student')
export class StudentController {
  /**
   * 构造函数
   *
   * @param studentSrv 学生服务
   */
  constructor(private readonly studentSrv: StudentService) {}

  /**
   * 学生列表（按可见范围过滤）
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 学生列表
   */
  @Get()
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  list(@UserId() userId: number, @Query() query: StudentQueryDto) {
    return this.studentSrv.list(userId, query);
  }

  /**
   * 学生详情
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @returns 学生视图
   */
  @Get(':id')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  show(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.studentSrv.show(userId, id);
  }

  /**
   * 创建学生档案
   *
   * @param userId 当前用户ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 学生视图
   */
  @Post()
  @Allow(ROLE_ADMIN, ROLE_PARENT)
  create(
    @UserId() userId: number,
    @Body() values: StudentCreateDto,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.create(userId, values, reqId);
  }

  /**
   * 修改学生档案
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 学生视图
   */
  @Patch(':id')
  @Allow(ROLE_ADMIN, ROLE_PARENT)
  update(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: StudentUpdateDto,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.update(userId, id, values, reqId);
  }

  /**
   * 绑定登录账号到学生档案
   *
   * 注：仅管理员 —— 家长只能管理“谁可以看孩子”，不能决定“孩子用哪个账号登录”。
   * 档案没有账号时学生端无法登录（`accountUserId` 为空 ⇒ 可见范围为空）。
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param values 目标账号
   * @param reqId 请求ID
   * @returns 绑定后的学生视图
   */
  @Post(':id/account')
  @Allow(ROLE_ADMIN)
  bindAccount(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: StudentAccountDto,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.bindAccount(userId, id, values.userId, reqId);
  }

  /**
   * 解除学生档案的账号绑定
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param reqId 请求ID
   * @returns 解除后的学生视图
   */
  @Delete(':id/account')
  @Allow(ROLE_ADMIN)
  unbindAccount(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.unbindAccount(userId, id, reqId);
  }

  /**
   * 某学生的关联账号
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @returns 关联列表
   */
  @Get(':id/relations')
  @Allow(ROLE_ADMIN)
  relations(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.studentSrv.relationsOf(userId, id);
  }

  /**
   * 绑定账号到学生（首期仅管理员）
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 关联视图
   */
  @Post(':id/relations')
  @Allow(ROLE_ADMIN)
  bind(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: StudentRelationCreateDto,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.bind(userId, id, values, reqId);
  }

  /**
   * 解除关联
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param relationId 关联ID
   * @param reqId 请求ID
   * @returns 是否成功
   */
  @Delete(':id/relations/:relationId')
  @Allow(ROLE_ADMIN)
  unbind(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('relationId', ParseIntPipe) relationId: number,
    @ReqId() reqId: number,
  ) {
    return this.studentSrv.unbind(userId, id, relationId, reqId);
  }
}
