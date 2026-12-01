/**
 * API Key 的 scope
 *
 * 注：首期只签发 `wq:write` —— 学生提交错题只需写；读接口走浏览器登录（JWT），
 * 不通过 Key 开放，避免"拿着 Key 就能批量导出自己全部错题"这类不必要的暴露。
 */

/** 写错题（采集图片、提交题目、确认） */
export const SCOPE_WQ_WRITE = 'wq:write';
/** 读错题（预留，首期不签发） */
export const SCOPE_WQ_READ = 'wq:read';

/** Key 的可见前缀，注：便于管理员在列表里辨认，不泄露 Key 本体 */
export const API_KEY_PREFIX = 'wqk_';

/** 随机段的字节数，注：base64url 编码后 24 字符，加上前缀共 28 字符 */
export const API_KEY_BODY_BYTES = 18;

/** 可见前缀长度（`wqk_` + 8 位），注：够辨认是哪把 Key，不足以反推本体 */
export const API_KEY_PREFIX_LENGTH = 12;

/** 最近使用时间的写入间隔（毫秒），注：不节流就是每个请求一次 UPDATE */
export const API_KEY_TOUCH_INTERVAL = 60 * 1000;

/**
 * 路由元数据：该路由只走 API Key 通道
 *
 * 注：放在常量文件里而不是装饰器文件里 —— `TokenGuard` 要读它，
 * 而装饰器文件依赖 `@nestjs/common` 的 `SetMetadata`，常量文件是纯字符串，谁都能引
 */
export const API_KEY_ONLY = 'apiKeyOnly';

/** 路由元数据：该路由要求的 scope */
export const API_KEY_SCOPE = 'apiKeyScope';
