// 外部依赖
import { describe, expect, it, vi } from 'vitest';

/**
 * 存储实现替身
 *
 * 注：必须在导入被测模块之前注册 —— `vi.mock` 会被提升，
 * 保证 `storageUrl` 拿到的是替身，单测不读真实环境变量、不碰磁盘
 */
const storage = vi.hoisted(() => ({
  url: vi.fn(async (key: string) => `/static/${key}`),
}));

vi.mock('./local.storage.js', () => ({
  /** 存储实现工厂替身 */
  fileStorage: () => storage,
}));

// 内部依赖
import { storageUrl } from './url.js';

describe('storageUrl', () => {
  it('空值返回空串，且不调用存储实现', async () => {
    expect(await storageUrl('')).toBe('');
    expect(await storageUrl(null)).toBe('');
    expect(await storageUrl(undefined)).toBe('');
    expect(await storageUrl('   ')).toBe('');
    expect(storage.url).not.toHaveBeenCalled();
  });

  it('外链原样返回', async () => {
    expect(await storageUrl('https://example.com/a.png')).toBe(
      'https://example.com/a.png',
    );
    expect(await storageUrl('//cdn.example.com/a.png')).toBe(
      '//cdn.example.com/a.png',
    );
    expect(await storageUrl('data:image/png;base64,AAA')).toBe(
      'data:image/png;base64,AAA',
    );
    expect(storage.url).not.toHaveBeenCalled();
  });

  it('已拼好的站内地址原样返回（不重复拼前缀）', async () => {
    expect(await storageUrl('/static/avatar/a.webp')).toBe(
      '/static/avatar/a.webp',
    );
    expect(storage.url).not.toHaveBeenCalled();
  });

  it('存储 key 交给存储实现换地址', async () => {
    expect(await storageUrl('avatar/a.webp')).toBe('/static/avatar/a.webp');
    expect(storage.url).toHaveBeenCalledWith('avatar/a.webp');
  });

  it('首尾空格不影响判定', async () => {
    expect(await storageUrl('  avatar/a.webp  ')).toBe('/static/avatar/a.webp');
  });
});
