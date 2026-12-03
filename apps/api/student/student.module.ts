// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { StudentRelationEntity } from './student-relation.entity.js';
import { SelfKeyController } from './self-key.controller.js';
import { StudentKeyController } from './student-key.controller.js';
import { StudentController } from './student.controller.js';
import { StudentEntity } from './student.entity.js';
import { StudentService } from './student.service.js';

/**
 * 学生档案模块
 *
 * 注：`StudentService` 需要导出 —— 后续 `wrong-question` / `stats` 模块都要用它的
 * `scopeOf()` 做数据隔离，避免各自再写一套判定。
 */
@Module({
  imports: [
    SharedModule,
    TypeOrmModule.forFeature([StudentEntity, StudentRelationEntity]),
  ],
  controllers: [StudentController, SelfKeyController, StudentKeyController],
  providers: [StudentService],
  exports: [StudentService],
})
export class StudentModule {}
