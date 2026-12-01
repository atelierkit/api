// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { SharedModule } from '@shared';
import { StudentModule } from '../student/student.module.js';
import { CaptureImageEntity } from './capture-image.entity.js';
import { CaptureController } from './capture.controller.js';
import { CaptureService } from './capture.service.js';

/**
 * 采集模块
 *
 * 注：`StudentModule` 用于 `/capture/ping` 取学生姓名；
 * `ApiKeyGuard` 与其依赖来自 `SharedModule`。
 */
@Module({
  imports: [
    SharedModule,
    StudentModule,
    TypeOrmModule.forFeature([CaptureImageEntity]),
  ],
  controllers: [CaptureController],
  providers: [CaptureService],
})
export class CaptureModule {}
