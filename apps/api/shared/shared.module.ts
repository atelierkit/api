// 外部依赖
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// 内部依赖
import { ApiKeyEntity } from './api-key/api-key.entity.js';
import { ApiKeyGuard } from './api-key/api-key.guard.js';
import { ApiKeyService } from './api-key/api-key.service.js';
import { EmailService } from './email/email.service.js';
import { DbMonitorService } from './monitor/monitor.service.js';
import { OperateEntity } from './operate/operate.entity.js';
import { OperateService } from './operate/operate.service.js';
import { PassportController } from './passport/passport.controller.js';
import { QueueService } from './queue/queue.service.js';
import { RedisService } from './redis/redis.service.js';
import { ReqEntity } from './req/req.entity.js';
import { ReqService } from './req/req.service.js';
import { RoleEntity, RoleLogEntity } from './role/role.entity.js';
import { RoleService } from './role/role.service.js';
import { SettingController } from './setting/setting.controller.js';
import { SettingEntity, SettingLogEntity } from './setting/setting.entity.js';
import { SettingService } from './setting/setting.service.js';
import { SetupService } from './setup/setup.service.js';
import { ShortcutController } from './shortcut/shortcut.controller.js';
import { TokenService } from './token/token.service.js';
import { AvatarService } from './user/avatar.service.js';
import { UserAvatarController } from './user/avatar.controller.js';
import { UserController } from './user/user.controller.js';
import { UserEntity, UserLogEntity } from './user/user.entity.js';
import { UserService } from './user/user.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ApiKeyEntity,
      OperateEntity,
      ReqEntity,
      SettingEntity,
      SettingLogEntity,
      RoleEntity,
      RoleLogEntity,
      UserEntity,
      UserLogEntity,
    ]),
  ],
  providers: [
    RedisService,
    OperateService,
    EmailService,
    ReqService,
    SettingService,
    QueueService,
    UserService,
    TokenService,
    RoleService,
    SetupService,
    AvatarService,
    DbMonitorService,
    ApiKeyService,
    ApiKeyGuard,
  ],
  controllers: [
    PassportController,
    UserController,
    UserAvatarController,
    ShortcutController,
    SettingController,
  ],
  exports: [
    RedisService,
    OperateService,
    EmailService,
    ReqService,
    SettingService,
    QueueService,
    RoleService,
    UserService,
    TokenService,
    SetupService,
    ApiKeyService,
    ApiKeyGuard,
  ],
})
export class SharedModule {}
