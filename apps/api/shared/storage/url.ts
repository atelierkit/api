// 内部依赖
import { fileStorage } from './local.storage.js';
import { isExternalUrl } from './storage.util.js';

/**
 * 存储值转可访问地址
 *
 * 注 1：库里只存存储 key（形如 `avatar/x.webp`），对外一律经此函数换地址 ——
 *      本地驱动返回 `/static/...`，对象存储驱动返回带时效的预签名地址；
 *      业务代码不要直接拼前缀，否则换驱动时会出现「写入在云上、读取找本地」的 404
 * 注 2：空值返回空串（前端回退首字符头像）；完整外链与站内绝对路径原样返回，
 *      后者留给前端按 `baseUrl` 拼 origin，服务端不做二次拼接
 *
 * @param value 存储 key，或历史遗留的外链 / 站内路径
 * @returns 可访问地址
 */
export async function storageUrl(
  value: string | null | undefined,
): Promise<string> {
  /** 归一化后的值 */
  const raw = (value ?? '').trim();
  if (raw === '') {
    return '';
  }
  // 外链与已经拼好的站内地址不再改写
  if (isExternalUrl(raw) || raw.startsWith('/')) {
    return raw;
  }
  return fileStorage().url(raw);
}
