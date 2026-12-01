/**
 * 采集图片的状态
 *
 * 注：这是**处理进度**，不是学习进度 —— 学习进度在 `teach_wrong_questions.status`。
 * 两者混在一起会导致"一张图里 3 题已掌握、3 题待复习"无法表达。
 */
export const CAPTURE_PENDING = 'pending';
/** 已切题并提交题目 */
export const CAPTURE_PARSED = 'parsed';
/** 图片已清理（保留记录，便于统计与审计） */
export const CAPTURE_ARCHIVED = 'archived';
/** 用户放弃这张图 */
export const CAPTURE_DISCARDED = 'discarded';
/** 图片状态取值 */
export const CAPTURE_STATUSES = [
  CAPTURE_PENDING,
  CAPTURE_PARSED,
  CAPTURE_ARCHIVED,
  CAPTURE_DISCARDED,
] as const;
/** 图片状态 */
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

/** 来源：WorkBuddy 桌面端 agent */
export const CAPTURE_SOURCE_WORKBUDDY = 'workbuddy';
/** 来源：H5 采集页（暂未实现，预留） */
export const CAPTURE_SOURCE_H5 = 'h5';

/**
 * 单张图片的大小上限（字节）
 *
 * 注：实测样本是 1600×2133 / 284KB（手机已重采样压缩），8MB 留了二十多倍余量，
 * 足够容纳未压缩的高像素原图，又能挡住误传的整页扫描 PDF 转图
 */
export const CAPTURE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * 允许的图片格式
 *
 * 注：与头像一致，只认 PNG / JPEG / WebP，**按文件头嗅探**而不是看文件名与
 * `Content-Type`（两者都可伪造）。HEIC 未列入：浏览器与 `<img>` 普遍不能直接渲染，
 * 要支持得先转码，成本另算
 */
export const CAPTURE_EXTENSIONS = ['png', 'jpg', 'webp'] as const;

/** 图片格式 */
export type CaptureExtension = (typeof CAPTURE_EXTENSIONS)[number];

/** 文件头嗅探结果到入库 MIME 的映射，注：入库值只取这张表，不采信客户端声明 */
export const CAPTURE_MIME: Record<CaptureExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

/**
 * 图片在存储中的 key 前缀
 *
 * 注：按学生分目录（`capture/<studentId>/<uuid>.<ext>`）—— 将来按人归档、按人清理
 * 都只需一次目录操作；文件名用 UUID，不含原始文件名（静态资源免令牌访问，靠不可猜测兜底）
 */
export const CAPTURE_KEY_PREFIX = 'capture/';

/** PostgreSQL 唯一约束冲突的错误码，注：并发重复上传时靠它兜底 */
export const PG_UNIQUE_VIOLATION = '23505';
