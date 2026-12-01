// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  API_KEY_BODY_BYTES,
  API_KEY_PREFIX,
  API_KEY_PREFIX_LENGTH,
} from './api-key.constant.js';
import { generateKey, hashKey, keyPrefixOf } from './api-key.util.js';

describe('生成 Key', () => {
  it('前缀是 wqk_，总长 28（前缀 4 + 18 字节 base64url 的 24 位）', () => {
    const key = generateKey();
    expect(key.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(key.length).toBe(API_KEY_PREFIX.length + 24);
    // 注：18 字节 base64 编码恰好 24 字符、无等号补位；字节数一变长度就变
    expect(API_KEY_BODY_BYTES).toBe(18);
  });

  it('随机段只含 base64url 字符（放进 header、URL 都不用转义）', () => {
    const key = generateKey();
    expect(/^wqk_[A-Za-z0-9_-]{24}$/.test(key)).toBe(true);
  });

  it('两次生成的 Key 不相同', () => {
    expect(generateKey()).not.toBe(generateKey());
  });
});

describe('计算 Key 摘要', () => {
  it('同一输入稳定，得到 64 位十六进制', () => {
    const key = 'wqk_abcdefghijklmnopqrstuvwx';
    const hash = hashKey(key);
    expect(hash).toBe(hashKey(key));
    expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
  });

  it('不同输入得到不同摘要', () => {
    expect(hashKey('wqk_a')).not.toBe(hashKey('wqk_b'));
  });

  it('大小写与空白敏感 —— 不做 trim 也不做归一化', () => {
    // 注：Key 是随机串不是口令，宽松处理只会让「粘错一个空格」变成查不到的谜之 401
    expect(hashKey('wqk_abc')).not.toBe(hashKey('wqk_ABC'));
    expect(hashKey('wqk_abc')).not.toBe(hashKey('wqk_abc '));
  });
});

describe('取可见前缀', () => {
  it('取前 12 位（wqk_ + 8 位随机）', () => {
    const key = 'wqk_1234567890abcdef';
    expect(keyPrefixOf(key)).toBe('wqk_12345678');
    expect(keyPrefixOf(key).length).toBe(API_KEY_PREFIX_LENGTH);
  });

  it('只暴露 12 位，剩余 16 位随机量不出现在前缀里', () => {
    const key = generateKey();
    expect(keyPrefixOf(key)).toBe(key.slice(0, 12));
    expect(key.slice(12)).toHaveLength(16);
  });
});
