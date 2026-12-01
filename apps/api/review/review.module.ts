// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { StudentModule } from '../student/student.module.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import { ReviewController } from './review.controller.js';
import { ReviewResultService } from './review.result.service.js';
import { ReviewService } from './review.service.js';

/**
 * 复习模块
 *
 * 注 1：与 `WrongQuestionModule` 并列而不是塞进去 —— 错题域管“内容与状态”，
 * 复习域管“什么时候再看一眼”，两者的写入口与失败语义不同（复习不写操作日志）。
 * 注 2：`WrongQuestionEntity` 直接注册在这里（不导出错题模块的 provider），
 * 避免两个模块互相 import 形成环。
 */
@Module({
  imports: [
    SharedModule,
    StudentModule,
    TypeOrmModule.forFeature([WrongQuestionEntity]),
  ],
  controllers: [ReviewController],
  providers: [ReviewService, ReviewResultService],
})
export class ReviewModule {}
