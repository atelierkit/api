// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { KnowledgePointController } from './knowledge-point.controller.js';
import { KnowledgePointEntity } from './knowledge-point.entity.js';
import { KnowledgePointService } from './knowledge-point.service.js';

/**
 * 知识点模块（扁平共享词表）
 *
 * 注：错题表里的 `node_ids` 只存编码、不建外键 —— 知识点停用/改名都不该连锁改动历史题目，
 * 名字的解析放在读取时做（`knowledge-point` 列表 + 前端缓存）。因此本模块与错题模块
 * 之间没有运行时依赖，只有"编码相同"这一约定。
 */
@Module({
  imports: [SharedModule, TypeOrmModule.forFeature([KnowledgePointEntity])],
  controllers: [KnowledgePointController],
  providers: [KnowledgePointService],
  exports: [KnowledgePointService],
})
export class KnowledgeModule {}
