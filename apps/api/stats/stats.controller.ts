// 外部依赖
import { Controller, Get, Query } from '@nestjs/common';
// 内部依赖
import {
  Allow,
  ROLE_ADMIN,
  ROLE_PARENT,
  ROLE_STUDENT,
  UserId,
} from '@shared';
// 注：查询 DTO 必须值导入 —— `import type` 会被擦除，ValidationPipe 不再校验/转换参数
import {
  StatsKnowledgeQueryDto,
  StatsOverviewQueryDto,
} from './stats.query.dto.js';
import { StatsService } from './stats.service.js';

/**
 * 统计（浏览器通道）
 *
 * 注：数据隔离在服务层的 `scopeOf()`，角色门禁只挡未登录与无关角色。
 */
@Controller('stats')
export class StatsController {
  /**
   * 构造函数
   *
   * @param statsSrv 统计服务
   */
  constructor(private readonly statsSrv: StatsService) {}

  /**
   * 总览（掌握率 / 复习量 / 到期数）
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 总览
   */
  @Get('overview')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  overview(@UserId() userId: number, @Query() query: StatsOverviewQueryDto) {
    return this.statsSrv.overview(userId, query);
  }

  /**
   * 知识点分布
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 分布
   */
  @Get('knowledge')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  knowledge(@UserId() userId: number, @Query() query: StatsKnowledgeQueryDto) {
    return this.statsSrv.knowledge(userId, query);
  }
}
