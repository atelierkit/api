// 外部依赖
import { Logger } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
// 内部依赖
import type { FileStorage } from './local.storage.js';
import {
  S3_ACCESS_KEY_KEY,
  S3_BUCKET_KEY,
  S3_ENDPOINT_KEY,
  S3_PUBLIC_ENDPOINT_KEY,
  S3_REGION_DEFAULT,
  S3_REGION_KEY,
  S3_SECRET_KEY_KEY,
  S3_URL_TTL_DEFAULT,
  S3_URL_TTL_KEY,
} from './storage.constant.js';
import { isSafeKey } from './storage.util.js';

/** 预签名函数，注：抽成依赖是为了单测不依赖真实 S3 客户端 */
export type PresignFn = (key: string, ttl: number) => Promise<string>;

/** 扩展名 → Content-Type，注：对象存储不会猜类型，写错会导致浏览器下载而不是显示 */
const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

/**
 * 按 key 推断 Content-Type
 *
 * @param key 存储 key
 * @returns MIME，未知扩展名回退二进制流
 */
export function contentTypeOf(key: string): string {
  /** 小写扩展名 */
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * S3 兼容存储（MinIO / 阿里云 OSS / AWS S3）
 *
 * 注 1：写入与删除走**内部地址**（容器网络），预签名走**对外地址** ——
 * 签名包含 Host，必须与浏览器实际访问的域名一致，否则 MinIO 会 `SignatureDoesNotMatch`。
 * 注 2：预签名是本地 HMAC 计算，不产生网络请求；因此对外客户端只需要地址与凭据。
 * 注 3：桶保持私有，读取一律靠短时签名 URL；对象存储侧不需要也不应该开匿名读。
 */
export class S3FileStorage implements FileStorage {
  private readonly logger = new Logger(S3FileStorage.name);

  /**
   * 构造函数
   *
   * @param client 内部 S3 客户端（写入/删除）
   * @param presign 预签名函数（对外地址）
   * @param bucket 桶名
   * @param ttl 预签名有效期（秒）
   */
  constructor(
    private readonly client: S3Client,
    private readonly presign: PresignFn,
    private readonly bucket: string,
    private readonly ttl: number,
  ) {}

  /**
   * 写入文件
   *
   * @param key 存储 key
   * @param data 文件内容
   */
  async put(key: string, data: Buffer): Promise<void> {
    if (!isSafeKey(key)) {
      throw new Error(`非法的存储 key：${key}`);
    }
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentTypeOf(key),
      }),
    );
  }

  /**
   * 删除文件
   *
   * 注：对象存储的删除是幂等的，不存在的 key 也返回成功；其它错误只记日志，
   * 与本地实现保持一致 —— 删除失败不该覆盖调用方正在处理的原始异常。
   *
   * @param key 存储 key
   */
  async remove(key: string): Promise<void> {
    if (!isSafeKey(key)) {
      this.logger.warn(`跳过非法的存储 key：${key}`);
      return;
    }
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    } catch (error) {
      this.logger.warn(`删除对象失败：${key}（${(error as Error).message}）`);
    }
  }

  /**
   * 生成预签名访问地址
   *
   * @param key 存储 key
   * @returns 带时效的 URL
   */
  async url(key: string): Promise<string> {
    if (!isSafeKey(key)) {
      throw new Error(`非法的存储 key：${key}`);
    }
    return this.presign(key, this.ttl);
  }
}

/**
 * 读取必填环境变量
 *
 * @param key 变量名
 * @returns 变量值
 */
function required(key: string): string {
  /** 去空白后的值 */
  const value = (process.env[key] ?? '').trim();
  if (!value) {
    throw new Error(`STORAGE_DRIVER=s3 时必须配置 ${key}`);
  }
  return value;
}

/**
 * 校验并归一化 endpoint
 *
 * @param key 变量名
 * @returns 去掉末尾斜杠的 URL
 */
function endpointOf(key: string): string {
  /** 原始值 */
  const value = required(key);
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('协议必须是 http/https');
    }
  } catch (error) {
    throw new Error(`${key} 不是合法的 URL：${(error as Error).message}`);
  }
  return value.replace(/\/+$/, '');
}

/**
 * 创建 S3 存储实现
 *
 * @returns 文件存储实现
 */
export function createS3Storage(): FileStorage {
  /** 内部地址 */
  const endpoint = endpointOf(S3_ENDPOINT_KEY);
  /** 对外地址，注：预签名必须按它签 */
  const publicEndpoint = endpointOf(S3_PUBLIC_ENDPOINT_KEY);
  /** 桶 */
  const bucket = required(S3_BUCKET_KEY);
  /** 区域 */
  const region = (process.env[S3_REGION_KEY] ?? S3_REGION_DEFAULT).trim();
  /** 凭据 */
  const credentials = {
    accessKeyId: required(S3_ACCESS_KEY_KEY),
    secretAccessKey: required(S3_SECRET_KEY_KEY),
  };
  /** 预签名有效期 */
  const configuredTtl = Number(process.env[S3_URL_TTL_KEY]);
  const ttl =
    Number.isInteger(configuredTtl) && configuredTtl > 0
      ? configuredTtl
      : S3_URL_TTL_DEFAULT;

  /** 内部客户端：写文件、删文件 */
  const client = new S3Client({
    region,
    endpoint,
    credentials,
    // MinIO 只支持 path-style（http://host/bucket/key），不开会解析成 bucket.host
    forcePathStyle: true,
  });
  /** 对外客户端：只用于本地签名，不发请求 */
  const publicClient = new S3Client({
    region,
    endpoint: publicEndpoint,
    credentials,
    forcePathStyle: true,
  });

  return new S3FileStorage(
    client,
    (key, seconds) =>
      getSignedUrl(
        publicClient,
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: seconds },
      ),
    bucket,
    ttl,
  );
}
