// 外部依赖
import {
  Controller,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
// 内部依赖
import { Allow } from '../common/common.controller.js';
import { ReqId } from '../req/req.decorator.js';
import { ROLE_ADMIN } from '../role/role.constant.js';
import { AVATAR_MAX_BYTES } from '../storage/storage.constant.js';
import { AvatarService, UploadedImage } from './avatar.service.js';
import { UserId } from './user.decorator.js';

/**
 * 用户头像控制器
 *
 * 注：与 `UserController` 同为 `user` 前缀但类名不同 —— `ReqInterceptor` 按类名记账，
 * 重名会让两类请求在日志里分不开
 */
@Controller('user/avatar')
export class UserAvatarController {
  /**
   * 构造函数
   *
   * @param avatarSrv 头像服务
   */
  constructor(private readonly avatarSrv: AvatarService) {}

  /**
   * 上传头像
   *
   * 注：走内存存储（multer 默认），校验文件头后再落盘 —— 先落盘再校验会留下脏文件；
   * `limits.fileSize` 超限由 multer 抛 413，业务层的 400 只兜「刚好绕过限制」的情况
   *
   * @param file 上传的图片（表单字段名固定为 `file`）
   * @param userId 当前用户ID
   * @param reqId 请求日志ID
   * @returns 新的头像地址
   */
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: AVATAR_MAX_BYTES, files: 1 },
    }),
  )
  upload(
    @UploadedFile() file: UploadedImage | undefined,
    @UserId() userId: number,
    @ReqId() reqId: number,
  ) {
    return this.avatarSrv.upload(file, userId, reqId);
  }

  /**
   * 管理员为目标用户上传头像
   *
   * 注 1：管理端「用户管理 → 编辑」用这个入口 —— 那里编辑的是别人的资料，
   *      不能走本人上传的接口（否则会把自己的头像写到自己名下）
   * 注 2：仅管理员可用，操作者与目标用户都会记入操作日志
   * 注 3：路由放在 `@Post()` 之后，避免 `:id` 命中 `user/avatar` 本身
   *
   * @param userId 当前用户ID（管理员）
   * @param id 目标用户ID
   * @param file 上传的图片（表单字段名固定为 `file`）
   * @param reqId 请求日志ID
   * @returns 目标用户的新头像地址
   */
  @Post(':id')
  @Allow(ROLE_ADMIN)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: AVATAR_MAX_BYTES, files: 1 },
    }),
  )
  uploadFor(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: UploadedImage | undefined,
    @ReqId() reqId: number,
  ) {
    return this.avatarSrv.uploadFor(userId, id, file, reqId);
  }
}
