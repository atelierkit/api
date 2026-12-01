// 外部依赖
import {
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomUUID } from 'node:crypto';
// 内部依赖
import {
  ValidationFailedException,
} from '../shared/common/validation.exception.js';
import { fileStorage } from '../shared/storage/local.storage.js';
import { sniffImageExtension } from '../shared/storage/storage.util.js';
import {
  CAPTURE_KEY_PREFIX,
  CAPTURE_MAX_BYTES,
  CAPTURE_MIME,
  CAPTURE_PENDING,
  CAPTURE_SOURCE_WORKBUDDY,
  PG_UNIQUE_VIOLATION,
} from './capture.constant.js';
import { CaptureCreateDto } from './capture.dto.js';
import { CaptureImageEntity } from './capture-image.entity.js';

/** 上传的图片（multer 内存存储产物的最小契约，不引 @types/multer 也能编译） */
export interface UploadedImageFile {
  /** 文件内容 */
  buffer: Buffer;
  /** 字节数，注：由 multer 按 `limits.fileSize` 计算 */
  size?: number;
  /** 客户端声明的 MIME，注：只用于日志，校验一律走文件头 */
  mimetype?: string;
  /** 原始文件名，注：绝不用于落盘路径 */
  originalname?: string;
}

/** 上传结果 */
export interface CaptureUploadResult {
  /** 图片ID */
  imageId: number;
  /** 是否为重复上传（true 表示库里已有同一张图，未重复落盘） */
  deduped: boolean;
  /** 可直接用于 `<img>` 的地址 */
  imageUrl: string;
}

/**
 * 采集服务
 *
 * 三条纪律（对应设计 §6 与 §12.2）：
 * 1. **`dedupe_key` 用收到的原始字节算** —— 不能用"归一化后的图"：手机发送端已重采样
 *    压缩过，同一张原图经不同压缩路径会得到不同哈希，去重直接失效；
 * 2. **重复上传返 200 + `deduped:true`，绝不返 409** —— agent 把 409 当失败会重试，
 *    越重试越失败；
 * 3. **先校验再落盘** —— 文件头不认识就不写文件，否则留下永远没人引用的脏文件。
 */
@Injectable()
export class CaptureService {
  /** 日志 */
  private readonly logger = new Logger(CaptureService.name);

  /**
   * 构造函数
   *
   * @param captureRepository 采集图片存储器
   */
  constructor(
    @InjectRepository(CaptureImageEntity)
    private readonly captureRepository: Repository<CaptureImageEntity>,
  ) {}

  /**
   * 上传一张图片
   *
   * @param file 上传的图片
   * @param values 表单文本字段
   * @param studentId Key 绑定的学生ID，注：身份来源，不接受请求体覆盖
   * @param reqId 请求日志ID
   * @returns 上传结果
   * @throws ForbiddenException 请求体里的学生ID与 Key 不一致时抛出
   * @throws ValidationFailedException 文件缺失、超限或格式不受支持时抛出
   */
  async upload(
    file: UploadedImageFile | undefined,
    values: CaptureCreateDto,
    studentId: number,
    reqId: number = 0,
  ): Promise<CaptureUploadResult> {
    // 注：一致性校验放在最前 —— 越权请求不该消耗一次写盘与一次查库
    if (values.studentId !== undefined && values.studentId !== studentId) {
      throw new ForbiddenException('请求体中的学生ID与访问密钥不一致');
    }
    if (!studentId) {
      // 守卫没挂上身份时宁可拒绝，也不能把图片记到「学生 0」名下
      throw new ForbiddenException('缺少学生身份');
    }
    if (!file?.buffer?.length) {
      throw ValidationFailedException.one('file', '请选择要上传的图片');
    }
    if ((file.size ?? file.buffer.length) > CAPTURE_MAX_BYTES) {
      throw ValidationFailedException.one(
        'file',
        `图片不能超过 ${Math.round(CAPTURE_MAX_BYTES / 1024 / 1024)}MB`,
      );
    }
    /** 文件头识别出的格式，注：不信 `mimetype` 与文件名 */
    const ext = sniffImageExtension(file.buffer);
    if (!ext) {
      throw ValidationFailedException.one(
        'file',
        '仅支持 PNG、JPEG、WebP 格式的图片',
      );
    }
    /** 去重键：sha256(原始字节)，注：与服务端文件内容一一对应，agent 无法伪造 */
    const dedupeKey = createHash('sha256')
      .update(file.buffer)
      .digest('hex');
    /** 既有同图记录 */
    const exists = await this.findByDedupeKey(studentId, dedupeKey);
    if (exists) {
      // 重复上传视作成功：agent 继续后续切题流程，不会误判失败而陷入重试
      return this.resultOf(exists, true);
    }
    /** 存储 key，注：按学生分目录，文件名用 UUID */
    const key = `${CAPTURE_KEY_PREFIX}${studentId}/${randomUUID()}.${ext}`;
    /** 存储实现 */
    const storage = fileStorage();
    await storage.put(key, file.buffer);
    /** 操作时间 */
    const at = Date.now();
    try {
      /** 写入结果 */
      const result = await this.captureRepository.insert({
        studentId,
        dedupeKey,
        path: key,
        thumbPath: '',
        // 注：宽高需要解码图片才能得到，本步不做（缩略图在后续切片里生成时一并回填）
        width: 0,
        height: 0,
        bytes: file.buffer.length,
        mime: CAPTURE_MIME[ext],
        note: (values.note ?? '').trim(),
        status: CAPTURE_PENDING,
        source: CAPTURE_SOURCE_WORKBUDDY,
        // 注：Key 通道没有登录用户，审计字段的用户ID记 0；归属看 studentId
        create: { userId: 0, at },
        update: { userId: 0, operate: 'create', operateId: 0, reqId, at },
      });
      return {
        imageId: Number(result.identifiers[0].id),
        deduped: false,
        imageUrl: await storage.url(key),
      };
    } catch (error) {
      // 落库失败先删掉刚写的文件，避免留下无人引用的孤儿文件
      await storage.remove(key);
      if (this.isUniqueViolation(error)) {
        // 并发重传：另一个请求先插进去了。这不是错误，按「重复上传」返回
        const again = await this.findByDedupeKey(studentId, dedupeKey);
        if (again) {
          return this.resultOf(again, true);
        }
      }
      throw error;
    }
  }

  /**
   * 按 (学生, 去重键) 查既有记录
   *
   * @param studentId 学生ID
   * @param dedupeKey 去重键
   * @returns 既有记录，没有则 null
   */
  private findByDedupeKey(
    studentId: number,
    dedupeKey: string,
  ): Promise<CaptureImageEntity | null> {
    return this.captureRepository.findOne({
      where: { studentId, dedupeKey },
    });
  }

  /**
   * 既有记录转上传结果
   *
   * @param entity 既有记录
   * @param deduped 是否重复
   * @returns 上传结果
   */
  private async resultOf(
    entity: CaptureImageEntity,
    deduped: boolean,
  ): Promise<CaptureUploadResult> {
    return {
      imageId: entity.id,
      deduped,
      // 注：S3 私有桶每次现签 URL，所以这里是异步；本地驱动直接返回静态路径
      imageUrl: await fileStorage().url(entity.path),
    };
  }

  /**
   * 是否唯一约束冲突
   *
   * 注：只把它当"并发重传"处理；其它数据库错误照常上抛，
   * 否则连接中断会被误报成"重复上传成功"，图片却根本没落库
   *
   * @param error 捕获的异常
   * @returns 是否 PG 23505
   */
  private isUniqueViolation(error: unknown): boolean {
    return (error as { code?: string })?.code === PG_UNIQUE_VIOLATION;
  }
}
