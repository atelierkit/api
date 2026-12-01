// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { KnowledgePointEntity } from '../knowledge/knowledge-point.entity.js';
import { StudentModule } from '../student/student.module.js';
import { WrongQuestionEntity } from '../wrong-question/wrong-question.entity.js';
import { StatsController } from './stats.controller.js';
import { StatsService } from './stats.service.js';

/**
 * 统计模块
 *
 * 注：直接注册两个实体（错题、知识点），不 import `WrongQuestionModule` /
 * `KnowledgeModule` —— 统计只读，不需要它们的写服务，反过来也不会形成环。
 */
@Module({
  imports: [
    SharedModule,
    StudentModule,
    TypeOrmModule.forFeature([WrongQuestionEntity, KnowledgePointEntity]),
  ],
  controllers: [StatsController],
  providers: [StatsService],
})
export class StatsModule {}
