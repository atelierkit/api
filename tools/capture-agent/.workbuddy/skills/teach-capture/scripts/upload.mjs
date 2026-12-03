/**
 * 上传一张错题图片
 *
 * 用法：node upload.mjs <图片路径> [--note "学生原话"]
 *
 * 结果以 JSON 打到 stdout（`{ imageId, deduped, imageUrl }`），过程信息打到 stderr，
 * 调用方可以直接 `JSON.parse(stdout)`。
 *
 * 注：`deduped: true` 表示这张图之前传过 —— **跳过识别**，直接用返回的 imageId
 * 走下一步即可，能省一次模型调用。
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';

import { loadConfig, request } from './config.mjs';

/** 与后端 `CAPTURE_MAX_BYTES` 保持一致 */
const MAX_BYTES = 8 * 1024 * 1024;

/** 允许的扩展名到 MIME */
const MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
]);

/**
 * 取 `--name value` 形式的参数
 *
 * @param {string} name 参数名（含 `--`）
 * @returns {string} 值，未提供时为空串
 */
function optionOf(name) {
  /** 参数位置 */
  const at = process.argv.indexOf(name);
  return at > 0 ? (process.argv[at + 1] ?? '') : '';
}

try {
  /** 第一个位置参数 */
  const target = process.argv[2];
  if (!target || target.startsWith('--')) {
    throw new Error('用法：node upload.mjs <图片路径> [--note "学生原话"]');
  }
  loadConfig();

  /** 绝对路径 */
  const path = resolve(target);
  /** 扩展名 */
  const ext = extname(path).toLowerCase();
  /** MIME */
  const mime = MIME.get(ext);
  if (!mime) {
    throw new Error(`不支持的格式 ${ext || '（无扩展名）'}，只接受 png / jpg / webp`);
  }
  /** 文件字节 */
  const bytes = readFileSync(path);
  if (bytes.length > MAX_BYTES) {
    throw new Error(
      `图片 ${(bytes.length / 1024 / 1024).toFixed(1)} MB，超过 8 MB 上限，请压缩后再传`,
    );
  }

  /** 内容哈希，注：与后端去重键同源（都是 sha256 原始字节） */
  const digest = createHash('sha256').update(bytes).digest('hex');
  console.error(
    `图片：${path}（${(bytes.length / 1024).toFixed(0)} KB，sha256 ${digest.slice(0, 12)}…）`,
  );

  /** 表单 */
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), path.split(/[\\/]/).pop());
  /** 学生原话，注：错因的唯一来源，别丢 */
  const note = optionOf('--note');
  if (note) {
    form.append('note', note);
  }

  /** 上传结果 */
  const result = await request('capture', { method: 'POST', body: form });
  console.error(
    result.deduped
      ? `这张图已经传过（imageId=${result.imageId}），可以跳过识别`
      : `上传成功（imageId=${result.imageId}）`,
  );
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(`上传失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
