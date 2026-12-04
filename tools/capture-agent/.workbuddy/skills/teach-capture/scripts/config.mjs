/**
 * 读取采集配置
 *
 * 两处来源，优先级从高到低：
 * 1. `~/.workbuddy/teach/` 下的凭据文件 —— 学生端「我的设备」页下载的，含地址与密钥；
 *    下载名带 Key 前缀（`teach-capture-xxxx.env`，便于区分多台设备），也接受固定的 `capture.env`；
 * 2. 项目根的 `teach.capture.json` —— 只放地址，**不放密钥**（项目可能被提交到 git）。
 *
 * 设计上刻意不支持命令行传 Key：`--key xxx` 会留在 shell 历史与进程列表里，
 * 与"凭据不经过对话"是同一条纪律。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 脚本所在目录 */
const HERE = dirname(fileURLToPath(import.meta.url));
/** 项目根目录：scripts → teach-capture → skills → .workbuddy → 根 */
const PROJECT_ROOT = resolve(HERE, '../../../..');

/**
 * 解析 KEY=VALUE 形式的文件
 *
 * @param {string} text 文件内容
 * @returns {Record<string, string>} 键值对
 */
function parseEnv(text) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const at = line.indexOf('=');
    if (at <= 0) {
      continue;
    }
    values[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return values;
}

/**
 * 定位凭据文件
 *
 * 学生端下载的文件名带 Key 前缀（`teach-capture-xxxx.env`），所以不能只认固定名：
 * 1. 有 `capture.env` 就用它；
 * 2. 否则目录里只有一个 `*.env` 就用它；
 * 3. 多于一个 → 报错并列出候选。**不猜**：猜错等于拿别人的 Key 往库里写。
 *
 * @returns {{ path: string } | { error: string }} 文件路径，或可直接展示给用户的错误
 */
function credentialFileOf() {
  /** 凭据目录 */
  const dir = join(homedir(), '.workbuddy', 'teach');
  /** 约定名 */
  const preferred = join(dir, 'capture.env');
  if (existsSync(preferred)) {
    return { path: preferred };
  }
  /** 目录下的候选 */
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.env'));
  } catch {
    names = [];
  }
  if (names.length === 1) {
    return { path: join(dir, names[0]) };
  }
  if (names.length > 1) {
    return {
      error:
        `目录 ~/.workbuddy/teach/ 下有多个配置文件（${names.join('、')}）。` +
        '请只保留要用的那一把，或把它改名为 capture.env。',
    };
  }
  return {
    error:
      '没有找到访问密钥。请到学生端「我的设备」生成一把 Key，下载后把文件放进 ' +
      '~/.workbuddy/teach/ 目录（不要贴进对话）。',
  };
}

/**
 * 读 KEY=VALUE 文件
 *
 * @param {string} path 文件路径
 * @returns {Record<string, string>} 键值对，读取失败时为空对象
 */
function readEnvFile(path) {
  try {
    return parseEnv(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * 读项目内的地址配置
 *
 * @returns {string} 地址，未配置时为空串
 */
function readProjectBase() {
  try {
    /** 项目配置 */
    const config = JSON.parse(
      readFileSync(join(PROJECT_ROOT, 'teach.capture.json'), 'utf8'),
    );
    return typeof config.baseUrl === 'string' ? config.baseUrl : '';
  } catch {
    return '';
  }
}

/**
 * 取出配置，缺项时给出可操作的提示
 *
 * @returns {{ apiBase: string, apiKey: string }} 配置
 * @throws {Error} 地址或密钥缺失时抛出
 */
export function loadConfig() {
  /** 凭据文件位置 */
  const located = credentialFileOf();
  if ('error' in located) {
    throw new Error(located.error);
  }
  /** 凭据文件内容 */
  const file = readEnvFile(located.path);
  /** 后端地址 */
  const apiBase = (file.TEACH_API_BASE || readProjectBase() || '').replace(/\/+$/, '');
  /** 访问密钥 */
  const apiKey = file.TEACH_API_KEY || '';

  if (!apiBase) {
    throw new Error(
      '没有配置后端地址。请在项目根的 teach.capture.json 里填 baseUrl，' +
        '或确认「我的设备」页下载的文件里 TEACH_API_BASE 有值。',
    );
  }
  if (!apiKey) {
    throw new Error(
      `配置文件里没有 TEACH_API_KEY：${located.path}。` +
        '请到学生端「我的设备」重新生成一个并下载（不要贴进对话）。',
    );
  }
  return { apiBase, apiKey };
}

/**
 * 带上密钥发起请求
 *
 * @param {string} path 接口路径
 * @param {RequestInit} [options] 请求选项
 * @returns {Promise<unknown>} 解析后的响应体
 * @throws {Error} 非 2xx 时抛出，消息里带状态码与后端原因
 */
export async function request(path, options = {}) {
  /** 配置 */
  const { apiBase, apiKey } = loadConfig();
  /** 响应 */
  const response = await fetch(`${apiBase}/${path.replace(/^\/+/, '')}`, {
    ...options,
    headers: { 'X-Api-Key': apiKey, ...(options.headers ?? {}) },
  });
  /** 响应文本 */
  const text = await response.text();
  /** 解析后的响应体 */
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    /** 后端原因 */
    const reason =
      (data && typeof data.message === 'string' && data.message) ||
      (data && Array.isArray(data.message) && data.message.join('；')) ||
      text ||
      `HTTP ${response.status}`;
    if (response.status === 401) {
      throw new Error(`密钥无效或已撤销（401）：${reason}`);
    }
    throw new Error(`请求失败（${response.status}）：${reason}`);
  }
  return data;
}
