// 外部依赖
import {
  Body,
  Controller,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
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
 * 切题结果入库（学生端 agent 专用，走 API Key 通道）
 *
 * 路径落在 `/capture/:imageId/questions` 而不是 `/wrong-question`：题目是**某张图的**
 * 切题结果，图片是主语（设计 §5）。控制器单独成类而不是并进 `CaptureController`，
 * 是因为它读写的是错题表 —— 采集模块不该知道错题的字段形状。
 *
 * 类上两个标记缺一不可（同 `CaptureController`）：
 * - `@ApiKeyOnly()`：让全局 `TokenGuard` 不要求 `token` 头；
 * - `@UseGuards(ApiKeyGuard)`：真正校验 Key 并把学生身份挂到 `req.params` 上。
 */
@Controller('capture')
@ApiKeyOnly()
@UseGuards(ApiKeyGuard)
export class CaptureQuestionController {
  /**
   * 构造函数
   *
   * @param questionSrv 错题服务
   */
  constructor(private readonly questionSrv: WrongQuestionService) {}

  /**
   * 批量提交一张图的切题结果
   *
   * 返回 `[{ id, seq, status }]`，与请求的 `items` 同序；题干不完整（`complete:false`）
   * 的题不入库，返回 `{ id: 0, seq, status: 'incomplete' }` 进「待重拍」。
   * 同一张图重复提交按 `(image_id, seq)` 覆盖，不会造出多份题。
   *
   * @param imageId 图片ID
   * @param values 切题结果
   * @param studentId Key 绑定的学生ID，注：身份来源，题目继承该身份
   * @param reqId 请求日志ID
   * @returns 逐题结果
   */
  @Post(':imageId/questions')
  @RequireScope(SCOPE_WQ_WRITE)
  submit(
    @Param('imageId', ParseIntPipe) imageId: number,
    @Body() values: QuestionBatchDto,
    @StudentKeyId() studentId: number,
    @ReqId() reqId: number,
  ) {
    return this.questionSrv.upsertBatch(imageId, studentId, values, reqId);
  }
}
