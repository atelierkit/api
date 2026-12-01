// 外部依赖
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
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
  UserRoles,
} from '@shared';
import {
  ReviewResultDto,
  ReviewUnmasterDto,
} from './review.dto.js';
// 注：必须是值导入 —— `import type` 会被编译期擦除，`design:paramtypes` 退化成 `Object`，
// 全局 ValidationPipe 就不再校验/转换这个参数，`?studentId=` / `?limit=` 会被整段丢弃
import {
  ReviewQueueQueryDto,
  ReviewSummaryQueryDto,
} from './review.query.dto.js';
import { ReviewResultService } from './review.result.service.js';
import { ReviewService } from './review.service.js';

/**
 * 复习（浏览器通道）
 *
 * 注 1：登录鉴权由全局 `TokenGuard` 完成，`@Allow` 只做角色门禁；
 * **真正的数据隔离在服务层的 `scopeOf()`**，角色门禁不防越权。
 * 注 2：路由声明顺序要紧 —— `queue` / `summary` 必须写在将来的 `:id/...` 之前，
 * 否则 `GET /review/queue` 会被 `:id` 先吃掉（Nest 按声明顺序匹配）。
 */
@Controller('review')
export class ReviewController {
  /**
   * 构造函数
   *
   * @param reviewSrv 复习队列服务
   * @param resultSrv 复习结果与掌握服务
   */
  constructor(
    private readonly reviewSrv: ReviewService,
    private readonly resultSrv: ReviewResultService,
  ) {}

  /**
   * 今日复习队列
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 队列与到期总数
   */
  @Get('queue')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  queue(@UserId() userId: number, @Query() query: ReviewQueueQueryDto) {
    return this.reviewSrv.queue(userId, query);
  }

  /**
   * 复习概览
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 各状态题数
   */
  @Get('summary')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  summary(@UserId() userId: number, @Query() query: ReviewSummaryQueryDto) {
    return this.reviewSrv.summary(userId, query.studentId);
  }

  /**
   * 提交一次复习结果
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 评分与复习次数
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   */
  @Post(':id/result')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  result(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: ReviewResultDto,
    @ReqId() reqId: number,
  ) {
    return this.resultSrv.review(userId, id, values, reqId);
  }

  /**
   * 标记掌握
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param roles 当前用户角色，注：掌握来源由服务层按它推导
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   */
  @Post(':id/master')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  master(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @UserRoles() roles: string[],
    @ReqId() reqId: number,
  ) {
    return this.resultSrv.master(userId, id, roles, reqId);
  }

  /**
   * 撤销掌握
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 撤销原因
   * @param reqId 请求ID
   * @returns 更新后的复习卡片
   */
  @Post(':id/unmaster')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  unmaster(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: ReviewUnmasterDto,
    @ReqId() reqId: number,
  ) {
    return this.resultSrv.unmaster(userId, id, values, reqId);
  }
}
