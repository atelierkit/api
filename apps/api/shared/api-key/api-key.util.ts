// 外部依赖
import { createHash, randomBytes } from 'node:crypto';
// 内部依赖
import {
  API_KEY_BODY_BYTES,
  API_KEY_PREFIX,
  API_KEY_PREFIX_LENGTH,
} from './api-key.constant.js';

/**
 * 生成一把新的 API Key
 *
 * 形态：`wqk_` + 18 字节随机数的 base64url 编码（24 字符），总长 28 字符。
 * 注：只在签发响应里出现这一次明文，服务端只留 `sha256`
 *
 * @returns 明文 Key
 */
export function generateKey(): string {
  return API_KEY_PREFIX + randomBytes(API_KEY_BODY_BYTES).toString('base64url');
}

/**
 * 计算 Key 的 sha256（十六进制）
 *
 * 注：对**收到的原始字符串**求哈希 —— 大小写敏感、不 trim、不去空白。
 * Key 是随机串而非口令，不存在"人记不住所以要宽松处理"的问题，
 * 宽松反而会让 `wqk_ab ` 这种带空格的粘贴在库里查不到，报错原因还看不出来
 *
 * @param key 明文 Key
 * @returns 64 位十六进制摘要
 */
export function hashKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

/**
 * 取 Key 的可见前缀
 *
 * @param key 明文 Key
 * @returns 前 12 位（`wqk_` + 8 位随机）
 */
export function keyPrefixOf(key: string): string {
  return key.slice(0, API_KEY_PREFIX_LENGTH);
}
