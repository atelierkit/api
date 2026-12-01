// 外部依赖
import {
  Body,
  Controller,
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
  WrongQuestionDiscardDto,
  WrongQuestionUpdateDto,
} from './wrong-question.dto.js';
import { WrongQuestionQueryDto } from './wrong-question.query.dto.js';
import { WrongQuestionQueryService } from './wrong-question.query.service.js';
import { WrongQuestionStateService } from './wrong-question.state.service.js';

/**
 * 错题（浏览器通道）
 *
 * 与 `CaptureQuestionController`（agent 通道、走 API Key）并存：同一个业务域，
 * 两种凭据互不替代 —— agent 只能写内容，浏览器的读与状态动作走 JWT。
 *
 * 注 1：登录鉴权由全局 `TokenGuard` 完成，`@Allow` 只做角色门禁；
 * **真正的数据隔离在服务层**（`scopeOf()` + 越权 404），
 * 角色门禁不防越权：`parent` 与 `parent` 之间也互相看不见。
 * 注 2：`student` 也在放行之列，但只能看到自己 —— 范围仍由 `scopeOf()` 决定。
 */
@Controller('wrong-question')
export class WrongQuestionController {
  /**
   * 构造函数
   *
   * @param querySrv 错题查询服务
   * @param stateSrv 错题状态与内容变更服务
   */
  constructor(
    private readonly querySrv: WrongQuestionQueryService,
    private readonly stateSrv: WrongQuestionStateService,
  ) {}

  /**
   * 错题列表
   *
   * 服务端分页（`pi` / `ps`），返回 `{ total, data }` 与 `operate` / `req` 两个日志列表一致，
   * 前端 `st` 配 `[page]="{ front: false }"` 直接可用。
   *
   * @param userId 当前用户ID
   * @param query 查询条件
   * @returns 总条数与当前页数据
   */
  @Get()
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  list(@UserId() userId: number, @Query() query: WrongQuestionQueryDto) {
    return this.querySrv.list(userId, query);
  }

  /**
   * 错题详情
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @returns 错题视图
   */
  @Get(':id')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  show(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.querySrv.show(userId, id);
  }

  /**
   * 修正草稿字段
   *
   * 注：只有 `draft` 可改。确认之后的题目是"家长看过并认可"的事实，
   * 改它会让内容与当时的判断脱节；确需修正就丢弃后重新录入（有记录的决定）。
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 提交内容
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   */
  @Patch(':id')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  update(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: WrongQuestionUpdateDto,
    @ReqId() reqId: number,
  ) {
    return this.stateSrv.update(userId, id, values, reqId);
  }

  /**
   * 确认入库（此后参与掌握度统计）
   *
   * 幂等：已确认过（含复习中 / 已掌握）的题再确认，返回当前数据而不是报错。
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   */
  @Post(':id/confirm')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  confirm(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @ReqId() reqId: number,
  ) {
    return this.stateSrv.confirm(userId, id, reqId);
  }

  /**
   * 丢弃（不删行，原因记进操作日志）
   *
   * 幂等：已丢弃的题再丢弃，返回当前数据。
   *
   * @param userId 当前用户ID
   * @param id 题目ID
   * @param values 丢弃原因
   * @param reqId 请求ID
   * @returns 变更后的错题视图
   */
  @Post(':id/discard')
  @Allow(ROLE_ADMIN, ROLE_PARENT, ROLE_STUDENT)
  discard(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: WrongQuestionDiscardDto,
    @ReqId() reqId: number,
  ) {
    return this.stateSrv.discard(userId, id, values, reqId);
  }
}
