// 外部依赖
import { ForbiddenException } from '@nestjs/common';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { ValidationFailedBody } from '../shared/common/validation.exception.js';
import { resetFileStorage } from '../shared/storage/local.storage.js';
import { CAPTURE_MAX_BYTES } from './capture.constant.js';
import { CaptureImageEntity } from './capture-image.entity.js';
import { CaptureService } from './capture.service.js';

/** 测试用上传根目录 */
let root = '';

/**
 * 构造 PNG 文件头
 *
 * @returns 至少 12 字节的 PNG 内容（嗅探函数只认前 12 字节）
 */
function pngBuffer(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
}

/**
 * 构造上传文件
 *
 * @param buffer 文件内容
 * @param size 声明大小，缺省取实际长度
 * @returns 上传文件
 */
function fileOf(buffer: Buffer, size: number = buffer.length) {
  return { buffer, size, mimetype: 'image/png', originalname: 'IMG_0001.png' };
}

/**
 * 造一条既有记录
 *
 * @param partial 覆盖字段
 * @returns 采集图片实体
 */
function recordOf(partial: Partial<CaptureImageEntity> = {}): CaptureImageEntity {
  return {
    id: 3,
    studentId: 1,
    dedupeKey: 'abc',
    path: 'capture/1/old.png',
    thumbPath: '',
    width: 0,
    height: 0,
    bytes: 12,
    mime: 'image/png',
    note: '',
    status: 'pending',
    source: 'workbuddy',
    create: { userId: 0, at: 1 },
    update: { userId: 0, operate: 'create', operateId: 0, reqId: 0, at: 1 },
    ...partial,
  } as CaptureImageEntity;
}

/**
 * 组装被测服务
 *
 * @param existing 首次查重时返回的记录，null 表示库里没有
 * @returns 被测服务与仓储替身
 */
function serviceOf(existing: CaptureImageEntity | null = null) {
  /** 仓储替身 */
  const captureRepository = {
    findOne: vi.fn(async (_arg: unknown) => existing),
    insert: vi.fn(async (_value: unknown) => ({ identifiers: [{ id: 9 }] })),
  };
  return {
    service: new CaptureService(captureRepository as never),
    captureRepository,
  };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'atelierkit-capture-'));
  process.env['UPLOAD_DIR'] = root;
  // 注：存储是模块级单例，缓存了旧的根目录，每个用例都要重置
  resetFileStorage();
});

afterEach(async () => {
  delete process.env['UPLOAD_DIR'];
  resetFileStorage();
  await rm(root, { recursive: true, force: true });
});

describe('上传前的校验', () => {
  it('没有文件 → 400 逐字段原因', async () => {
    const { service } = serviceOf();
    /** 捕获的异常 */
    const error = await service
      .upload(undefined, {}, 1, 88)
      .catch((err: unknown) => err);
    expect((error as { getStatus(): number }).getStatus()).toBe(400);
    expect(
      ((error as { getResponse(): ValidationFailedBody }).getResponse()).fields,
    ).toEqual([{ field: 'file', reason: '请选择要上传的图片' }]);
  });

  it('超过 8MB → 400，且不落盘不查库', async () => {
    const { service, captureRepository } = serviceOf();

    await expect(
      service.upload(fileOf(pngBuffer(), CAPTURE_MAX_BYTES + 1), {}, 1, 88),
    ).rejects.toThrow(/8MB/);
    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  });

  it('文件头不是图片 → 400（只认文件头，不信 mimetype 与文件名）', async () => {
    const { service, captureRepository } = serviceOf();
    /** 伪装成 png 的纯文本 */
    const fake = { ...fileOf(Buffer.from('not an image at all')), mimetype: 'image/png' };

    await expect(service.upload(fake, {}, 1, 88)).rejects.toThrow(/PNG/);
    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  });

  it('请求体里的学生ID与 Key 不一致 → 403（越权请求不消耗写盘与查库）', async () => {
    const { service, captureRepository } = serviceOf();

    await expect(
      service.upload(fileOf(pngBuffer()), { studentId: 2 }, 1, 88),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(captureRepository.findOne).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  });

  it('守卫没挂上身份（studentId 为 0）→ 403，不能把图片记到学生 0 名下', async () => {
    const { service, captureRepository } = serviceOf();

    await expect(
      service.upload(fileOf(pngBuffer()), {}, 0, 88),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(captureRepository.insert).not.toHaveBeenCalled();
  });
});

describe('首次上传', () => {
  it('落盘 + 插行，返回 deduped:false 与可访问地址', async () => {
    const { service, captureRepository } = serviceOf();

    const result = await service.upload(
      fileOf(pngBuffer()),
      { note: ' 符号搞错了 ' },
      1,
      88,
    );

    expect(result.deduped).toBe(false);
    expect(result.imageId).toBe(9);
    expect(result.imageUrl).toMatch(/^\/static\/capture\/1\/[0-9a-f-]{36}\.png$/);
    // 存储 key 带学生目录，磁盘上确实有这一份
    const names = await readdir(join(root, 'capture', '1'));
    expect(names).toHaveLength(1);
    expect(result.imageUrl).toContain(names[0]);
    /** 写入的列 */
    const value = captureRepository.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(value).toMatchObject({
      studentId: 1,
      // 注：MIME 来自文件头嗅探，不采信客户端声明的 image/png
      mime: 'image/png',
      status: 'pending',
      source: 'workbuddy',
      note: '符号搞错了',
      bytes: pngBuffer().length,
    });
    expect(String(value['dedupeKey'])).toMatch(/^[0-9a-f]{64}$/);
  });

  it('去重键随内容变化：同一学生换一张图不算重复', async () => {
    const { service, captureRepository } = serviceOf();
    /** 另一张图（不同字节） */
    const other = Buffer.concat([pngBuffer(), Buffer.from('different')]);

    await service.upload(fileOf(pngBuffer()), {}, 1, 88);
    await service.upload(fileOf(other), {}, 1, 88);

    /** 两次写入的去重键 */
    const keys = captureRepository.insert.mock.calls.map(
      (call) => (call[0] as Record<string, unknown>)['dedupeKey'],
    );
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('重复上传', () => {
  it('返回 deduped:true 与既有 imageId，不重复落盘也不插行', async () => {
    const { service, captureRepository } = serviceOf(recordOf());

    const result = await service.upload(fileOf(pngBuffer()), {}, 1, 88);

    expect(result).toEqual({
      imageId: 3,
      deduped: true,
      imageUrl: '/static/capture/1/old.png',
    });
    expect(captureRepository.insert).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  });

  it('并发重传撞唯一索引（23505）时按重复上传返回，而不是 500', async () => {
    const { service, captureRepository } = serviceOf();
    captureRepository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(recordOf());
    // 另一个请求抢先插入了同一张图
    captureRepository.insert.mockRejectedValue({ code: '23505' });

    const result = await service.upload(fileOf(pngBuffer()), {}, 1, 88);

    expect(result).toMatchObject({ imageId: 3, deduped: true });
    // 先写的那份文件要删掉，否则库里一条记录对应两份文件
    expect(await readdir(join(root, 'capture', '1'))).toEqual([]);
  });

  it('非唯一约束的落库失败照常上抛，并删掉刚写的文件', async () => {
    const { service, captureRepository } = serviceOf();
    captureRepository.insert.mockRejectedValue(new Error('连接中断'));

    await expect(
      service.upload(fileOf(pngBuffer()), {}, 1, 88),
    ).rejects.toThrow('连接中断');
    expect(await readdir(join(root, 'capture', '1'))).toEqual([]);
  });
});
