// 内部依赖
import {
  QUESTION_CONFIRMED,
  QUESTION_DISCARDED,
  QUESTION_DRAFT,
  QUESTION_MASTERED,
  QUESTION_REVIEWING,
  type QuestionStatus,
} from '../wrong-question/wrong-question.constant.js';
import { isDue } from '../review/review.schedule.js';

/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 参与统计的一条错题（只取聚合需要的列） */
export interface StatsRow {
  /** 题目ID */
  id: number;
  /** 状态 */
  status: QuestionStatus;
  /** 累计复习次数 */
  reviewCount: number;
  /** 最近复习时间（毫秒），0 表示从未复习 */
  lastReviewAt: number;
  /** 下次复习时间（毫秒），0 表示待复习 */
  nextReviewAt: number;
  /** 知识点ID列表 */
  nodeIds: string[];
}

/** 总览 */
export interface StatsOverview {
  /** 参与统计的题目数（confirmed + reviewing + mastered） */
  total: number;
  /** 已确认、未开始复习 */
  confirmed: number;
  /** 复习中 */
  reviewing: number;
  /** 已掌握 */
  mastered: number;
  /** 草稿（未参与统计） */
  draft: number;
  /** 已丢弃（未参与统计） */
  discarded: number;
  /** 今日到期（confirmed / reviewing 且已到期） */
  due: number;
  /** 掌握率 = mastered / total，0–1 */
  masteryRate: number;
  /** 累计复习次数（所有题的 review_count 之和） */
  totalReviews: number;
  /** 至少复习过一次的题目数 */
  reviewedQuestions: number;
  /** 平均每道已复习题的复习次数 */
  avgReviews: number;
  /**
   * 最近 N 天内复习过的题目数
   *
   * 注：这是「题数」不是「次数」—— 库里只保留每题最近一次复习时间，
   * 无法还原“某天复习了几次”。要看每日复习量需要逐次复习日志（尚未建表）。
   */
  recentReviewed: number;
  /** 统计口径里的天数（recentReviewed 的窗口） */
  days: number;
}

/** 单个知识点的分布 */
export interface KnowledgeStatItem {
  /** 知识点ID（编码） */
  id: string;
  /** 显示名，注：词表里找不到时回落为编码 */
  name: string;
  /** 题目数（一道题命中多个知识点时会在多行各计一次） */
  total: number;
  /** 已掌握题数 */
  mastered: number;
  /** 掌握率 = mastered / total */
  masteryRate: number;
  /** 累计复习次数 */
  reviews: number;
}

/** 知识点分布 */
export interface KnowledgeStats {
  /** 参与统计的题目数 */
  total: number;
  /** 至少归到一个知识点的题目数 */
  classified: number;
  /** 没有知识点的题目数 */
  unclassified: number;
  /** 按题目数降序的知识点分布 */
  data: KnowledgeStatItem[];
}

/**
 * 是否参与统计
 *
 * 注：只有 `confirmed` 之后才是“家长认可的事实”；草稿是 agent 刚识别、人还没看，
 * 丢弃的是看过了不要的 —— 两者混进掌握率会让分母失真。
 *
 * @param status 题目状态
 * @returns 是否参与统计
 */
export function isCounted(status: QuestionStatus): boolean {
  return (
    status === QUESTION_CONFIRMED ||
    status === QUESTION_REVIEWING ||
    status === QUESTION_MASTERED
  );
}

/**
 * 计算总览
 *
 * @param rows 该学生（或全部可见学生）的错题
 * @param now 当前时刻（毫秒）
 * @param days 最近复习窗口（天）
 * @returns 总览
 */
export function overviewOf(
  rows: StatsRow[],
  now: number,
  days: number,
): StatsOverview {
  /** 各状态计数 */
  const counts = {
    confirmed: 0,
    reviewing: 0,
    mastered: 0,
    draft: 0,
    discarded: 0,
  };
  /** 今日到期 */
  let due = 0;
  /** 累计复习次数 */
  let totalReviews = 0;
  /** 复习过的题目数 */
  let reviewedQuestions = 0;
  /** 最近窗口内复习过的题目数 */
  let recentReviewed = 0;
  /** 窗口起点 */
  const since = now - days * DAY_MS;

  for (const row of rows) {
    if (row.status === QUESTION_CONFIRMED) {
      counts.confirmed += 1;
    } else if (row.status === QUESTION_REVIEWING) {
      counts.reviewing += 1;
    } else if (row.status === QUESTION_MASTERED) {
      counts.mastered += 1;
    } else if (row.status === QUESTION_DRAFT) {
      counts.draft += 1;
    } else if (row.status === QUESTION_DISCARDED) {
      counts.discarded += 1;
    }

    if (
      (row.status === QUESTION_CONFIRMED ||
        row.status === QUESTION_REVIEWING) &&
      isDue(row.nextReviewAt, now)
    ) {
      due += 1;
    }
    // 注：复习量只算参与统计的题 —— 已丢弃的题可能复习过，把它的次数算进来会虚高
    if (isCounted(row.status)) {
      totalReviews += Math.max(0, row.reviewCount);
      if (row.reviewCount > 0) {
        reviewedQuestions += 1;
      }
      if (row.lastReviewAt > 0 && row.lastReviewAt >= since) {
        recentReviewed += 1;
      }
    }
  }

  /** 参与统计的题目数 */
  const total = counts.confirmed + counts.reviewing + counts.mastered;
  return {
    total,
    ...counts,
    due,
    masteryRate: total ? counts.mastered / total : 0,
    totalReviews,
    reviewedQuestions,
    avgReviews: reviewedQuestions
      ? Math.round((totalReviews / reviewedQuestions) * 100) / 100
      : 0,
    recentReviewed,
    days,
  };
}

/**
 * 计算知识点分布
 *
 * 注 1：只统计参与统计的题（confirmed / reviewing / mastered）。
 * 注 2：一道题有多个知识点时会在多行各计一次，所以各项 `total` 之和 ≥ `classified`；
 * `total` 与 `classified` 仍按题数计，两个口径不要混用。
 *
 * @param rows 错题
 * @param names 知识点编码 → 显示名
 * @returns 知识点分布
 */
export function knowledgeOf(
  rows: StatsRow[],
  names: Map<string, string>,
): KnowledgeStats {
  /** 参与统计的题 */
  const counted = rows.filter((row) => isCounted(row.status));
  /** 分布累加器 */
  const bucket = new Map<
    string,
    { total: number; mastered: number; reviews: number }
  >();
  /** 没有知识点的题目数 */
  let unclassified = 0;

  for (const row of counted) {
    if (row.nodeIds.length === 0) {
      unclassified += 1;
      continue;
    }
    // 注：同一题里重复的 nodeId 只计一次（入参可能带重复，不能让一题在同一行算两次）
    for (const nodeId of new Set(row.nodeIds)) {
      const item = bucket.get(nodeId) ?? {
        total: 0,
        mastered: 0,
        reviews: 0,
      };
      item.total += 1;
      if (row.status === QUESTION_MASTERED) {
        item.mastered += 1;
      }
      item.reviews += Math.max(0, row.reviewCount);
      bucket.set(nodeId, item);
    }
  }

  const data = Array.from(bucket.entries())
    .map(([id, item]) => ({
      id,
      name: names.get(id) ?? id,
      total: item.total,
      mastered: item.mastered,
      masteryRate: item.total ? item.mastered / item.total : 0,
      reviews: item.reviews,
    }))
    .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));

  return {
    total: counted.length,
    classified: counted.length - unclassified,
    unclassified,
    data,
  };
}
