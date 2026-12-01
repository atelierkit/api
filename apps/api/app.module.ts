// 外部依赖
import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import {
  DbErrorFilter,
  ReqInterceptor,
  RetryAfterFilter,
  SetupGuard,
  SharedModule,
  TokenGuard,
} from '@shared';
import { AdminModule } from './admin/admin.module.js';
import { AliyunModule } from './aliyun/aliyun.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CaptureModule } from './capture/capture.module.js';
import { CloudModule } from './cloud/cloud.module.js';
import { buildDataSourceOptions } from './database/data-source.options.js';
import { DataModule } from './data/data.module.js';
import { KnowledgeModule } from './knowledge/knowledge.module.js';
import { ReviewModule } from './review/review.module.js';
import { StatsModule } from './stats/stats.module.js';
import { StudentModule } from './student/student.module.js';
import { TencentModule } from './tencent/tencent.module.js';
import { VALIDATION_PIPE_OPTIONS } from './validation.options.js';
import { WrongQuestionModule } from './wrong-question/wrong-question.module.js';

/** 主模块 */
@Module({
  imports: [
    ConfigModule.forRoot({
      // 开发/联调按 APP_PROFILE 加载 profile 文件，.env 作兜底
      envFilePath: [`.env.${process.env.APP_PROFILE}`, '.env'],
    }),
    TypeOrmModule.forRootAsync({
      /**
       * 连接参数与迁移 CLI 共用一份（`database/data-source.options.ts`）
       *
       * 注：这里不再单写 host/port/synchronize。两边各写一套的实际后果是
       * 「应用连的库」与「迁移落的库」可以不同，而本地只连一个库时完全看不出来。
       * `synchronize` 也随之恒为 false —— 表结构只由迁移决定，dev / demo 没有例外。
       */
      useFactory: () => buildDataSourceOptions(),
    }),
    SharedModule,
    AuthModule,
    CloudModule,
    TencentModule,
    AliyunModule,
    AdminModule,
    DataModule,
    // 教辅业务模块（错题 / 知识点 / 复习 / 统计），与运维模块同进程
    StudentModule,
    CaptureModule,
    WrongQuestionModule,
    KnowledgeModule,
    ReviewModule,
    StatsModule,
  ],
  providers: [
    // 注：全局守卫按注册顺序执行，初始化守卫必须排在令牌守卫之前
    { provide: APP_GUARD, useClass: SetupGuard },
    { provide: APP_GUARD, useClass: TokenGuard },
    { provide: APP_FILTER, useClass: RetryAfterFilter },
    { provide: APP_FILTER, useClass: DbErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: ReqInterceptor },
    { provide: APP_PIPE, useValue: new ValidationPipe(VALIDATION_PIPE_OPTIONS) },
  ],
})
export class AppModule {}
