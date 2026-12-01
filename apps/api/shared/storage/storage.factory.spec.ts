// 外部依赖
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// 内部依赖
import {
  fileStorage,
  LocalFileStorage,
  resetFileStorage,
} from './local.storage.js';
import {
  S3_ACCESS_KEY_KEY,
  S3_BUCKET_KEY,
  S3_ENDPOINT_KEY,
  S3_PUBLIC_ENDPOINT_KEY,
  S3_SECRET_KEY_KEY,
  S3_URL_TTL_KEY,
  STORAGE_DRIVER_KEY,
} from './storage.constant.js';

/** 本组测试涉及的环境变量 */
const KEYS = [
  STORAGE_DRIVER_KEY,
  S3_ENDPOINT_KEY,
  S3_PUBLIC_ENDPOINT_KEY,
  S3_BUCKET_KEY,
  S3_ACCESS_KEY_KEY,
  S3_SECRET_KEY_KEY,
  S3_URL_TTL_KEY,
];

/** 测试前的环境快照 */
let snapshot: Record<string, string | undefined> = {};

beforeEach(() => {
  snapshot = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  for (const key of KEYS) {
    delete process.env[key];
  }
  resetFileStorage();
});

afterEach(() => {
  for (const key of KEYS) {
    if (snapshot[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = snapshot[key];
    }
  }
  resetFileStorage();
});

describe('fileStorage 驱动选择', () => {
  it('默认使用本地磁盘', () => {
    expect(fileStorage()).toBeInstanceOf(LocalFileStorage);
  });

  it('未知驱动直接报错，不静默回退本地', () => {
    process.env[STORAGE_DRIVER_KEY] = 'oss';

    expect(() => fileStorage()).toThrow(/不支持的 STORAGE_DRIVER/);
  });

  it('s3 驱动缺配置时报出具体变量名', () => {
    process.env[STORAGE_DRIVER_KEY] = 's3';
    process.env[S3_ENDPOINT_KEY] = 'http://172.18.0.21:9000';

    expect(() => fileStorage()).toThrow(/S3_PUBLIC_ENDPOINT/);
  });

  it('s3 配置齐全时返回可签名地址的存储实现', async () => {
    process.env[STORAGE_DRIVER_KEY] = 's3';
    process.env[S3_ENDPOINT_KEY] = 'http://172.18.0.21:9000';
    process.env[S3_PUBLIC_ENDPOINT_KEY] = 'https://img.example.com';
    process.env[S3_BUCKET_KEY] = 'teach';
    process.env[S3_ACCESS_KEY_KEY] = 'access';
    process.env[S3_SECRET_KEY_KEY] = 'secret';
    process.env[S3_URL_TTL_KEY] = '60';

    const url = await fileStorage().url('capture/2026/11/a.png');

    expect(url).toContain('https://img.example.com/teach/capture/2026/11/a.png');
    expect(url).toContain('X-Amz-Signature=');
  });

  it('对外地址协议不合法时拒绝启动', () => {
    process.env[STORAGE_DRIVER_KEY] = 's3';
    process.env[S3_ENDPOINT_KEY] = 'http://172.18.0.21:9000';
    process.env[S3_PUBLIC_ENDPOINT_KEY] = 'ftp://img.example.com';
    process.env[S3_BUCKET_KEY] = 'teach';
    process.env[S3_ACCESS_KEY_KEY] = 'access';
    process.env[S3_SECRET_KEY_KEY] = 'secret';

    expect(() => fileStorage()).toThrow(/协议必须是 http\/https/);
  });
});
