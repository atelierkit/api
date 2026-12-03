/**
 * 提交前本地校验
 *
 * 用法：node validate.mjs <解析结果.json>
 *
 * 目的是把"字段漏了、长度超了"这类错误挡在本地 —— 让后端返回 400 再改，
 * 一次往返几十秒，而 agent 往往要改两三遍。
 *
 * 校验规则与后端 DTO 对齐（`wrong-question.dto.ts`），任何一处改动都要两边同步。
 * 成功后打印题目数，退出码 0；有错逐条列出，退出码 1。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** 与后端常量保持一致 */
const LIMIT = {
  /** 题干 */
  stem: 4000,
  /** 题干 LaTeX */
  stemLatex: 8000,
  /** 答案 / 学生作答 */
  answer: 4000,
  /** 错误情况 */
  errorAnalysis: 2000,
  /** 正确解法 */
  solution: 8000,
  /** 单批题数 */
  batch: 50,
  /** 思维链步数 */
  steps: 20,
  /** 单步标题 */
  stepTitle: 120,
  /** 单步正文 */
  stepDetail: 4000,
  /** 知识点个数 */
  nodes: 12,
  /** 选项个数 */
  options: 8,
};

/** 枚举取值 */
const ENUM = {
  type: ['fill', 'choice', 'solve', 'judge'],
  verdict: ['right', 'wrong', 'unknown'],
  causeTags: ['concept', 'calc', 'reading', 'careless', 'unknown'],
  solutionSource: ['agent', 'parent', 'teacher'],
};

/**
 * 校验一段文本
 *
 * @param {unknown} value 值
 * @param {string} path 字段路径
 * @param {number} max 最大长度
 * @param {boolean} required 是否必填
 * @param {string[]} errors 错误收集器
 */
function checkText(value, path, max, required, errors) {
  if (value === undefined || value === null || value === '') {
    if (required) {
      errors.push(`${path} 不能为空`);
    }
    return;
  }
  if (typeof value !== 'string') {
    errors.push(`${path} 必须是文本`);
    return;
  }
  if (value.trim().length === 0 && required) {
    errors.push(`${path} 不能是空白`);
  }
  if (value.length > max) {
    errors.push(`${path} 超过 ${max} 字（当前 ${value.length}）`);
  }
}

/**
 * 校验枚举
 *
 * @param {unknown} value 值
 * @param {string} path 字段路径
 * @param {readonly string[]} allowed 允许值
 * @param {string[]} errors 错误收集器
 */
function checkEnum(value, path, allowed, errors) {
  if (value === undefined || value === null) {
    return;
  }
  if (!allowed.includes(/** @type {string} */ (value))) {
    errors.push(`${path} 只能是 ${allowed.join(' / ')}，当前是 ${String(value)}`);
  }
}

/**
 * 校验单题
 *
 * @param {Record<string, unknown>} item 一道题
 * @param {number} index 下标
 * @param {string[]} errors 错误收集器
 */
function checkItem(item, index, errors) {
  /** 字段前缀 */
  const at = `items[${index}]`;
  if (!item || typeof item !== 'object') {
    errors.push(`${at} 必须是对象`);
    return;
  }
  if (!Number.isInteger(item.seq) || item.seq < 1 || item.seq > 999) {
    errors.push(`${at}.seq 必须是 1–999 的整数`);
  }
  checkEnum(item.type, `${at}.type`, ENUM.type, errors);
  checkText(item.stem, `${at}.stem`, LIMIT.stem, true, errors);
  checkText(item.stemLatex, `${at}.stemLatex`, LIMIT.stemLatex, false, errors);
  checkText(item.answer, `${at}.answer`, LIMIT.answer, false, errors);
  checkText(item.studentAnswer, `${at}.studentAnswer`, LIMIT.answer, false, errors);
  checkText(item.errorAnalysis, `${at}.errorAnalysis`, LIMIT.errorAnalysis, false, errors);
  checkText(item.solution, `${at}.solution`, LIMIT.solution, false, errors);
  checkEnum(item.verdict, `${at}.verdict`, ENUM.verdict, errors);
  checkEnum(item.solutionSource, `${at}.solutionSource`, ENUM.solutionSource, errors);

  if (typeof item.complete !== 'boolean') {
    errors.push(`${at}.complete 必填，且必须是 true / false`);
  }
  if (item.answerStruck !== undefined && typeof item.answerStruck !== 'boolean') {
    errors.push(`${at}.answerStruck 必须是 true / false`);
  }
  if (
    item.difficulty !== undefined &&
    (!Number.isInteger(item.difficulty) || item.difficulty < 1 || item.difficulty > 5)
  ) {
    errors.push(`${at}.difficulty 必须是 1–5 的整数`);
  }
  if (
    item.confidence !== undefined &&
    (typeof item.confidence !== 'number' || item.confidence < 0 || item.confidence > 1)
  ) {
    errors.push(`${at}.confidence 必须是 0–1 的数字`);
  }

  if (item.nodeIds !== undefined) {
    if (!Array.isArray(item.nodeIds)) {
      errors.push(`${at}.nodeIds 必须是数组`);
    } else if (item.nodeIds.length > LIMIT.nodes) {
      errors.push(`${at}.nodeIds 最多 ${LIMIT.nodes} 个`);
    }
  }
  if (item.causeTags !== undefined) {
    if (!Array.isArray(item.causeTags)) {
      errors.push(`${at}.causeTags 必须是数组`);
    } else {
      for (const tag of item.causeTags) {
        checkEnum(tag, `${at}.causeTags`, ENUM.causeTags, errors);
      }
    }
  }
  if (item.options !== undefined) {
    if (!Array.isArray(item.options)) {
      errors.push(`${at}.options 必须是数组`);
    } else if (item.options.length > LIMIT.options) {
      errors.push(`${at}.options 最多 ${LIMIT.options} 个`);
    } else {
      item.options.forEach((option, optionIndex) => {
        const base = `${at}.options[${optionIndex}]`;
        if (!option || typeof option !== 'object') {
          errors.push(`${base} 必须是对象`);
          return;
        }
        checkText(option.key, `${base}.key`, 8, true, errors);
        checkText(option.text, `${base}.text`, 500, false, errors);
      });
    }
  }
  if (item.thinkingChain !== undefined) {
    if (!Array.isArray(item.thinkingChain)) {
      errors.push(`${at}.thinkingChain 必须是数组`);
    } else if (item.thinkingChain.length > LIMIT.steps) {
      errors.push(`${at}.thinkingChain 最多 ${LIMIT.steps} 步`);
    } else {
      item.thinkingChain.forEach((step, stepIndex) => {
        const base = `${at}.thinkingChain[${stepIndex}]`;
        if (!step || typeof step !== 'object') {
          errors.push(`${base} 必须是对象`);
          return;
        }
        checkText(step.title, `${base}.title`, LIMIT.stepTitle, true, errors);
        checkText(step.detail, `${base}.detail`, LIMIT.stepDetail, true, errors);
      });
    }
  }
}

try {
  /** 目标文件 */
  const target = process.argv[2];
  if (!target || target.startsWith('--')) {
    throw new Error('用法：node validate.mjs <解析结果.json>');
  }
  /** 解析结果 */
  const payload = JSON.parse(readFileSync(resolve(target), 'utf8'));
  /** 错误清单 */
  const errors = [];

  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) {
    throw new Error('JSON 顶层必须是对象，且含 items 数组');
  }
  if (payload.autoConfirm !== undefined && typeof payload.autoConfirm !== 'boolean') {
    errors.push('autoConfirm 必须是 true / false');
  }
  if (payload.items.length === 0) {
    errors.push('items 至少要有一道题');
  }
  if (payload.items.length > LIMIT.batch) {
    errors.push(`一次最多 ${LIMIT.batch} 道题（当前 ${payload.items.length}）`);
  }
  payload.items.forEach((item, index) => checkItem(item, index, errors));

  if (errors.length) {
    console.error(`校验未通过，共 ${errors.length} 处：`);
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }
  console.error(`校验通过：${payload.items.length} 道题`);
} catch (error) {
  console.error(`校验失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
