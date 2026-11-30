// 外部依赖
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
// 内部依赖
import { fileStorage } from '../storage/local.storage.js';
import { AVATAR_KEY_PREFIX, AVATAR_MAX_BYTES } from '../storage/storage.constant.js';
import { sniffImageExtension } from '../storage/storage.util.js';
import { storageUrl } from '../storage/url.js';
import { UserService } from './user.service.js';

/** 上传的图片（multer 内存存储产物的最小契约，不引 @types/multer 也能编译） */
export interface UploadedImage {
  /** 文件内容 */
  buffer: Buffer;
  /** 字节数，注：由 multer 按 `limits.fileSize` 截断前计算 */
  size: number;
  /** 客户端声明的 MIME，注：仅用于日志，校验一律走文件头 */
  mimetype?: string;
  /** 原始文件名，注：绝不用于落盘路径 */
  originalname?: string;
}

/** 头像服务 */
@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  /**
   * 构造函数
   *
   * @param userSrv 用户服务
   */
  constructor(private readonly userSrv: UserService) {}

  /**
   * 上传当前用户的头像
   *
   * 注：先写文件再落库；落库失败时把刚写入的文件删掉，避免留下无人引用的孤儿文件
   *
   * @param file 上传的图片
   * @param userId 当前用户ID
   * @param reqId 请求日志ID
   * @returns 可直接用于 `<img>` 的访问地址（对象存储下是带时效的签名地址）
   * @throws BadRequestException 文件缺失、超限或格式不受支持时抛出
   */
  async upload(
    file: UploadedImage | undefined,
    userId: number,
    reqId: number = 0,
  ): Promise<{ avatar: string }> {
    /** 存储 key */
    const key = await this.save(file);
    return this.commit(key, userId, userId, reqId);
  }

  /**
   * 由管理员为指定用户上传头像
   *
   * 注 1：与「本人上传」共用同一套校验与落盘逻辑，区别只在落库的目标用户与操作者
   * 注 2：不复用 `upload` 加一个可选 `userId` 参数 —— 同一条路径上出现
   *      「传了 id 就改别人」的分支，越权面比多一条路由大得多
   *
   * @param operatorId 操作的管理员ID
   * @param targetId 目标用户ID
   * @param file 上传的图片
   * @param reqId 请求日志ID
   * @returns 目标用户的新头像地址
   * @throws BadRequestException 文件缺失、超限或格式不受支持时抛出
   */
  async uploadFor(
    operatorId: number,
    targetId: number,
    file: UploadedImage | undefined,
    reqId: number = 0,
  ): Promise<{ avatar: string }> {
    /** 存储 key */
    const key = await this.save(file);
    return this.commit(key, targetId, operatorId, reqId);
  }

  /**
   * 校验并写入文件，返回存储 key
   *
   * @param file 上传的图片
   * @returns 存储 key
   * @throws BadRequestException 文件缺失、超限或格式不受支持时抛出
   */
  private async save(file: UploadedImage | undefined): Promise<string> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('请选择要上传的图片！');
    }
    if (file.size > AVATAR_MAX_BYTES) {
      throw new BadRequestException(
        `图片不能超过${Math.round(AVATAR_MAX_BYTES / 1024 / 1024)}MB！`,
      );
    }
    /** 文件头识别出的扩展名 */
    const ext = sniffImageExtension(file.buffer);
    if (!ext) {
      throw new BadRequestException('仅支持 PNG、JPEG、WebP 格式的图片！');
    }
    /** 存储 key，注：UUID 命名，不含用户信息与原始文件名（静态资源免令牌访问，靠不可猜测兜底） */
    const key = `${AVATAR_KEY_PREFIX}${randomUUID()}.${ext}`;
    await fileStorage().put(key, file.buffer);
    this.logger.log(
      `写入头像文件：${key}（${file.buffer.length} 字节，声明类型 ${file.mimetype ?? '未知'}）`,
    );
    return key;
  }

  /**
   * 落库并返回访问地址
   *
   * 注 1：落库只存 key，域名与访问前缀由存储实现拼，换驱动时数据不用迁移
   * 注 2：落库失败时删除刚写入的文件，避免孤儿对象
   * 注 3：返回与列表/详情同口径的地址 —— 否则上传后能看、刷新后地址又变了一种形态
   *
   * @param key 存储 key
   * @param userId 头像归属的用户ID
   * @param operatorId 发起操作的用户ID
   * @param reqId 请求日志ID
   * @returns 新的头像地址
   */
  private async commit(
    key: string,
    userId: number,
    operatorId: number,
    reqId: number,
  ): Promise<{ avatar: string }> {
    try {
      await this.userSrv.update(userId, { avatar: key }, operatorId, reqId);
    } catch (error) {
      await fileStorage().remove(key);
      throw error;
    }
    this.logger.log(`用户 ${userId} 更新头像：${key}（操作者 ${operatorId}）`);
    return { avatar: await storageUrl(key) };
  }
}
