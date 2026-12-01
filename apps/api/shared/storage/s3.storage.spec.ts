// 外部依赖
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import type { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import { contentTypeOf, S3FileStorage } from './s3.storage.js';

/**
 * 组装被测实现
 *
 * @param options 覆盖项
 * @returns 存储与替身
 */
function storageOf(options: { send?: unknown; presign?: unknown } = {}) {
  /** S3 客户端替身 */
  const send = vi.fn(
    options.send ??
      (async () => {
        return {};
      }),
  );
  /** 预签名替身 */
  const presign = vi.fn(
    options.presign ??
      (async (key: string, ttl: number) => {
        return `https://img.example.com/teach/${key}?ttl=${ttl}`;
      }),
  );
  return {
    storage: new S3FileStorage(
      { send } as unknown as S3Client,
      presign as never,
      'teach',
      60,
    ),
    send,
    presign,
  };
}

describe('contentTypeOf', () => {
  it('按扩展名给出图片类型', () => {
    expect(contentTypeOf('a.png')).toBe('image/png');
    expect(contentTypeOf('a.JPG')).toBe('image/jpeg');
    expect(contentTypeOf('a.webp')).toBe('image/webp');
  });

  it('未知扩展名回退二进制流', () => {
    expect(contentTypeOf('a.bin')).toBe('application/octet-stream');
    expect(contentTypeOf('noext')).toBe('application/octet-stream');
  });
});

describe('S3FileStorage', () => {
  it('put 写入桶、key、内容与正确的 Content-Type', async () => {
    const { storage, send } = storageOf();

    await storage.put('capture/1/a.png', Buffer.from('x'));

    const command = send.mock.calls[0][0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'teach',
      Key: 'capture/1/a.png',
      ContentType: 'image/png',
    });
  });

  it('put 拒绝非法 key', async () => {
    const { storage, send } = storageOf();

    await expect(storage.put('../escape.png', Buffer.from('x'))).rejects.toThrow(
      /非法的存储 key/,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('remove 发 DeleteObject；失败只记日志不抛错', async () => {
    const { storage, send } = storageOf();
    await storage.remove('capture/1/a.png');
    const command = send.mock.calls[0][0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'teach',
      Key: 'capture/1/a.png',
    });

    const failing = storageOf({
      send: async () => {
        throw new Error('network down');
      },
    });
    await expect(
      failing.storage.remove('capture/1/a.png'),
    ).resolves.toBeUndefined();
  });

  it('remove 对非法 key 只跳过，不发请求', async () => {
    const { storage, send } = storageOf();

    await expect(storage.remove('/etc/passwd')).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('url 用配置的有效期调用预签名', async () => {
    const { storage, presign } = storageOf();

    const url = await storage.url('capture/1/a.png');

    expect(presign).toHaveBeenCalledWith('capture/1/a.png', 60);
    expect(url).toContain('ttl=60');
  });

  it('url 拒绝非法 key', async () => {
    const { storage, presign } = storageOf();

    await expect(storage.url('a/../../b.png')).rejects.toThrow(/非法的存储 key/);
    expect(presign).not.toHaveBeenCalled();
  });
});
