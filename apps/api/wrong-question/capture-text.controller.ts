// 外部依赖
import { Body, Controller, Post, UseGuards } from '@nestjs/common';
// 内部依赖
import {
  ApiKeyGuard,
  ApiKeyOnly,
  RequireScope,
  ReqId,
  SCOPE_WQ_WRITE,
  StudentKeyId,
} from '@shared';
import { QuestionBatchDto } from './wrong-question.dto.js';
import { WrongQuestionService } from './wrong-question.service.js';

/**
 * 纯文字录入（学生端 agent 专用，走 API Key 通道）
 *
 * 与 `CaptureQuestionController` 并列而不是并进它：那条路由的主语是**一张图**
 * （`/capture/:imageId/questions`），这条没有图；合并会让"图片是否存在"变成
 * 每个分支都要判的可选条件。
 *
 * 类上两个标记缺一不可（同 `CaptureController`）：
 * - `@ApiKeyOnly()`：让全局 `TokenGuard` 不要求 `token` 头；
 * - `@UseGuards(ApiKeyGuard)`：真正校验 Key 并把学生身份挂到请求上。
 */
@Controller('capture')
@ApiKeyOnly()
@UseGuards(ApiKeyGuard)
export class CaptureTextController {
  /**
   * 构造函数
   *
   * @param questionSrv 错题服务
   */
  constructor(private readonly questionSrv: WrongQuestionService) {}

  /**
   * 提交一批没有图片的错题
   *
   * 响应形状与 `/capture/:imageId/questions` 完全一致（`[{ id, seq, status }]`），
   * 客户端不需要为两条通道写两套解析逻辑。
   *
   * @param values 题目与解析内容
   * @param studentId Key 绑定的学生ID，注：身份来源，题目继承该身份
   * @param reqId 请求日志ID
   * @returns 逐题结果
   */
  @Post('text')
  @RequireScope(SCOPE_WQ_WRITE)
  submit(
    @Body() values: QuestionBatchDto,
    @StudentKeyId() studentId: number,
    @ReqId() reqId: number,
  ) {
    return this.questionSrv.createTextBatch(studentId, values, reqId);
  }
}
