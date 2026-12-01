/** 头像对象在存储中的 key 前缀，注：`users.avatar` 只存 key（形如 `avatar/<uuid>.webp`），不存域名与访问路径 */
export const AVATAR_KEY_PREFIX = 'avatar/';

/** 静态资源访问前缀，注：由 `main.ts` 的 `useStaticAssets` 提供，与存储根目录一一对应 */
export const STATIC_URL_PREFIX = '/static/';

/** 头像文件大小上限（字节），注：前端已裁到 256×256，2MB 足够且能挡住误传原图 */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** 头像允许的扩展名，注：不含 svg（同源打开即可执行脚本）与 gif（无意义且攻击面更大） */
export const AVATAR_EXTENSIONS = ['png', 'jpg', 'webp'] as const;

/** 头像允许的扩展名类型 */
export type AvatarExtension = (typeof AVATAR_EXTENSIONS)[number];

/** 上传目录环境变量，注：容器部署时必须挂卷并指向卷内目录，否则重建容器即丢文件 */
export const UPLOAD_DIR_KEY = 'UPLOAD_DIR';

/** 上传目录默认值（相对启动工作目录） */
export const UPLOAD_DIR_DEFAULT = 'data/uploads';

/** 存储驱动环境变量，注：`local`（默认）或 `s3` */
export const STORAGE_DRIVER_KEY = 'STORAGE_DRIVER';
/** 本地磁盘驱动 */
export const STORAGE_DRIVER_LOCAL = 'local';
/** S3 兼容驱动（MinIO / 阿里云 OSS / AWS S3） */
export const STORAGE_DRIVER_S3 = 's3';

/** S3 内部访问地址（容器网络内），形如 http://172.18.0.21:9000 */
export const S3_ENDPOINT_KEY = 'S3_ENDPOINT';
/** S3 对外访问地址，形如 https://img.example.com；预签名 URL 按它签名 */
export const S3_PUBLIC_ENDPOINT_KEY = 'S3_PUBLIC_ENDPOINT';
/** 桶名 */
export const S3_BUCKET_KEY = 'S3_BUCKET';
/** 区域，注：MinIO 不校验，给 us-east-1 即可 */
export const S3_REGION_KEY = 'S3_REGION';
/** 访问密钥 */
export const S3_ACCESS_KEY_KEY = 'S3_ACCESS_KEY';
/** 访问密钥密码 */
export const S3_SECRET_KEY_KEY = 'S3_SECRET_KEY';
/** 预签名有效期（秒） */
export const S3_URL_TTL_KEY = 'S3_URL_TTL';

/** S3 默认区域 */
export const S3_REGION_DEFAULT = 'us-east-1';
/** 预签名默认有效期：1 小时，注：图片是学生作业，不宜发长期有效的链接 */
export const S3_URL_TTL_DEFAULT = 3600;
