/**
 * 提交解析结果
 *
 * 两种用法：
 *   node submit.mjs --image 12 result.json    提交"这张图的切题结果"
 *   node submit.mjs --text result.json        提交没有图片的题
 *
 * 结果（`[{ id, seq, status }]`）以 JSON 打到 stdout，过程信息打到 stderr。
 * `status` 为 `incomplete` 的项表示题干残缺、**没有入库**，需要重拍。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadConfig, request } from './config.mjs';

/**
 * 读取并解析 JSON
 *
 * @param {string} path 文件路径
 * @returns {Record<string, unknown>} 解析结果
 */
function readPayload(path) {
  if (!path) {
    throw new Error('缺少 JSON 文件路径');
  }
  return JSON.parse(readFileSync(resolve(path), 'utf8'));
}

try {
  /** 模式 */
  const mode = process.argv[2];
  if (mode !== '--image' && mode !== '--text') {
    throw new Error(
      '用法：node submit.mjs --image <imageId> <json>  或  node submit.mjs --text <json>',
    );
  }
  loadConfig();

  /** 响应 */
  let refs;
  if (mode === '--image') {
    /** 图片ID */
    const imageId = Number(process.argv[3]);
    if (!Number.isInteger(imageId) || imageId <= 0) {
      throw new Error('--image 后面要跟上传接口返回的 imageId');
    }
    /** 解析结果 */
    const payload = readPayload(process.argv[4]);
    refs = await request(`capture/${imageId}/questions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } else {
    /** 解析结果 */
    const payload = readPayload(process.argv[3]);
    refs = await request('capture/text', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  /** 逐题结果 */
  const list = Array.isArray(refs) ? refs : [];
  /** 待重拍 */
  const incomplete = list.filter((item) => item.status === 'incomplete');
  /** 待复核 */
  const draft = list.filter((item) => item.status === 'draft');

  console.error(
    `已提交 ${list.length} 道：确认 ${list.filter((item) => item.status === 'confirmed').length}、` +
      `待复核 ${draft.length}、待重拍 ${incomplete.length}`,
  );
  if (incomplete.length) {
    console.error(
      `题干残缺、未入库的题号：${incomplete.map((item) => item.seq).join('、')} —— 请重拍这几题`,
    );
  }
  console.log(JSON.stringify(list));
} catch (error) {
  console.error(`提交失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
