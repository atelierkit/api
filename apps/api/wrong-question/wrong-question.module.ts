// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { CaptureImageEntity } from '../capture/capture-image.entity.js';
import { StudentModule } from '../student/student.module.js';
import { CaptureQuestionController } from './capture-question.controller.js';
import { CaptureTextController } from './capture-text.controller.js';
import { WrongQuestionController } from './wrong-question.controller.js';
import { WrongQuestionEntity } from './wrong-question.entity.js';
import { WrongQuestionQueryService } from './wrong-question.query.service.js';
import { WrongQuestionService } from './wrong-question.service.js';
import { WrongQuestionStateService } from './wrong-question.state.service.js';

/**
 * 错题模块
 *
 * 已完成：三张表（M2 第一步）、批量切题入库（`POST /capture/:imageId/questions`）、
 * 浏览器通道的列表 / 详情 / 修正 / 确认 / 丢弃（M3 前两步）。
 * 待补：知识点（M3 第三步）。
 *
 * 注：`CaptureImageEntity` 注册在这里，是因为提交题目时要校验「这张图是不是本 Key 的学生」
 * 并把图片状态推进到 `parsed` —— 采集模块不需要为此反向依赖错题模块。
 * `StudentModule` 引进来是为了复用 `StudentService.scopeOf()`，不自己重写权限判定。
 */
@Module({
  imports: [
    SharedModule,
    StudentModule,
    TypeOrmModule.forFeature([WrongQuestionEntity, CaptureImageEntity]),
  ],
  controllers: [
    CaptureQuestionController,
    CaptureTextController,
    WrongQuestionController,
  ],
  providers: [
    WrongQuestionService,
    WrongQuestionQueryService,
    WrongQuestionStateService,
  ],
  exports: [WrongQuestionService, WrongQuestionQueryService],
})
export class WrongQuestionModule {}
