// 外部依赖
import {
  Body,
  Controller,
  Get,
  Param,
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
  KnowledgePointCreateDto,
  KnowledgePointQueryDto,
  KnowledgePointUpdateDto,
} from './knowledge-point.dto.js';
import { KnowledgePointService } from './knowledge-point.service.js';

/**
 * 知识点维护（扁平共享词表）
 *
 * 注 1：词表没有学生维度 —— 一道题的 `node_ids` 引用的是全局编码，
 * 所以读不需要 `scopeOf()`，写只受角色门禁约束。
 * 注 2：**不提供删除**。删掉一行会让历史题目的知识点悬空；下线用 `PATCH { status: false }`。
 * 注 3：`student` 可以读（录题与复习时要显示知识点名字），但不能改 ——
 * 方案 §4.2 里维护知识点的角色是 admin 与 parent。
 */
@Controller('knowledge')
export class KnowledgePointController {
  /**
   * 构造函数
   *
   * @param pointSrv 知识点服务
   */
  constructor(private readonly pointSrv: KnowledgePointService) {}

  /**
   * 知识点列表
   *
   * @param query 查询条件
   * @returns 总条数与当前页数据
   */
  @Get()
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  list(@Query() query: KnowledgePointQueryDto) {
    return this.pointSrv.list(query);
  }

  /**
   * 新建知识点
   *
   * @param userId 当前用户ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 知识点视图
   */
  @Post()
  @Allow(ROLE_ADMIN, ROLE_PARENT)
  create(
    @UserId() userId: number,
    @Body() values: KnowledgePointCreateDto,
    @ReqId() reqId: number,
  ) {
    return this.pointSrv.create(userId, values, reqId);
  }

  /**
   * 修改知识点
   *
   * 注：编码不可改（题目里存的是它），只开放名称、学科、年级、别名、排序与启用状态。
   *
   * @param userId 当前用户ID
   * @param id 知识点编码
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 知识点视图
   */
  @Patch(':id')
  @Allow(ROLE_ADMIN, ROLE_PARENT)
  update(
    @UserId() userId: number,
    @Param('id') id: string,
    @Body() values: KnowledgePointUpdateDto,
    @ReqId() reqId: number,
  ) {
    return this.pointSrv.update(userId, id, values, reqId);
  }
}
