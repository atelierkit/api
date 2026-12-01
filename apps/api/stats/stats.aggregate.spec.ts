// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  knowledgeOf,
  overviewOf,
  type StatsRow,
} from './stats.aggregate.js';

/** 一天毫秒数 */
const DAY = 24 * 60 * 60 * 1000;
/** 测试时刻 */
const NOW = Date.UTC(2026, 10, 29, 1, 0, 0);

/**
 * 造一行错题
 *
 * @param partial 覆盖字段
 * @returns 聚合行
 */
function rowOf(partial: Partial<StatsRow> = {}): StatsRow {
  return {
    id: 1,
    status: 'confirmed',
    reviewCount: 0,
    lastReviewAt: 0,
    nextReviewAt: 0,
    nodeIds: [],
    ...partial,
  };
}

describe('overviewOf', () => {
  it('空数据返回全 0，掌握率不出现 NaN', () => {
    expect(overviewOf([], NOW, 7)).toEqual({
      total: 0,
      confirmed: 0,
      reviewing: 0,
      mastered: 0,
      draft: 0,
      discarded: 0,
      due: 0,
      masteryRate: 0,
      totalReviews: 0,
      reviewedQuestions: 0,
      avgReviews: 0,
      recentReviewed: 0,
      days: 7,
    });
  });

  it('只把 confirmed / reviewing / mastered 计入分母', () => {
    const result = overviewOf(
      [
        rowOf({ id: 1 }),
        rowOf({ id: 2, status: 'reviewing', nextReviewAt: NOW - 1 }),
        rowOf({ id: 3, status: 'mastered' }),
        rowOf({ id: 4, status: 'draft' }),
        rowOf({ id: 5, status: 'discarded' }),
      ],
      NOW,
      7,
    );

    expect(result.total).toBe(3);
    expect(result.draft).toBe(1);
    expect(result.discarded).toBe(1);
    expect(result.masteryRate).toBeCloseTo(1 / 3, 6);
  });

  it('到期只算 confirmed / reviewing，且 0 视为待复习', () => {
    const result = overviewOf(
      [
        rowOf({ id: 1, nextReviewAt: 0 }),
        rowOf({ id: 2, status: 'reviewing', nextReviewAt: NOW - 1 }),
        rowOf({ id: 3, status: 'reviewing', nextReviewAt: NOW + DAY }),
        rowOf({ id: 4, status: 'mastered', nextReviewAt: 0 }),
      ],
      NOW,
      7,
    );

    expect(result.due).toBe(2);
  });

  it('复习量：累计次数、复习过的题数与平均值', () => {
    const result = overviewOf(
      [
        rowOf({ id: 1, reviewCount: 2 }),
        rowOf({ id: 2, status: 'reviewing', reviewCount: 3 }),
        rowOf({ id: 3, status: 'mastered', reviewCount: 5 }),
        rowOf({ id: 4, status: 'draft', reviewCount: 9 }),
      ],
      NOW,
      7,
    );

    expect(result.totalReviews).toBe(10);
    expect(result.reviewedQuestions).toBe(3);
    // 10 / 3 = 3.333... → 保留两位
    expect(result.avgReviews).toBe(3.33);
  });

  it('最近复习题数按窗口过滤，从未复习的不算', () => {
    const result = overviewOf(
      [
        rowOf({ id: 1, reviewCount: 1, lastReviewAt: NOW - DAY }),
        rowOf({ id: 2, reviewCount: 1, lastReviewAt: NOW - 8 * DAY }),
        rowOf({ id: 3, reviewCount: 1, lastReviewAt: NOW - 2 * DAY }),
        rowOf({ id: 4 }),
      ],
      NOW,
      7,
    );

    expect(result.recentReviewed).toBe(2);
    expect(result.days).toBe(7);
  });

  it('负数复习次数按 0 处理，不让脏数据拉低总量', () => {
    const result = overviewOf([rowOf({ reviewCount: -3 })], NOW, 7);

    expect(result.totalReviews).toBe(0);
    expect(result.reviewedQuestions).toBe(0);
  });
});

describe('knowledgeOf', () => {
  /** 名称表 */
  const names = new Map([
    ['A', '一元一次方程'],
    ['B', '分式'],
  ]);

  it('排除草稿与已丢弃，统计未归类题数', () => {
    const result = knowledgeOf(
      [
        rowOf({ id: 1, nodeIds: ['A'] }),
        rowOf({ id: 2, status: 'reviewing', nodeIds: ['A'] }),
        rowOf({ id: 3, status: 'mastered', nodeIds: [] }),
        rowOf({ id: 4, status: 'draft', nodeIds: ['C'] }),
        rowOf({ id: 5, status: 'discarded', nodeIds: ['C'] }),
      ],
      names,
    );

    expect(result.total).toBe(3);
    expect(result.classified).toBe(2);
    expect(result.unclassified).toBe(1);
    expect(result.data.map((item) => item.id)).toEqual(['A']);
  });

  it('同一题内重复的知识点只计一次', () => {
    const result = knowledgeOf([rowOf({ nodeIds: ['A', 'A'] })], names);

    expect(result.data[0].total).toBe(1);
  });

  it('掌握率与复习次数按知识点累加', () => {
    const result = knowledgeOf(
      [
        rowOf({ id: 1, nodeIds: ['A', 'B'], reviewCount: 2 }),
        rowOf({ id: 2, status: 'mastered', nodeIds: ['A'], reviewCount: 3 }),
      ],
      names,
    );

    const a = result.data.find((item) => item.id === 'A');
    const b = result.data.find((item) => item.id === 'B');
    expect(a).toMatchObject({ total: 2, mastered: 1, reviews: 5 });
    expect(a?.masteryRate).toBe(0.5);
    expect(b).toMatchObject({ total: 1, mastered: 0, reviews: 2 });
  });

  it('词表里找不到的知识点回落为编码', () => {
    const result = knowledgeOf([rowOf({ nodeIds: ['unknown-id'] })], names);

    expect(result.data[0]).toMatchObject({ id: 'unknown-id', name: 'unknown-id' });
  });

  it('按题目数降序，数量相同按编码升序', () => {
    const result = knowledgeOf(
      [
        rowOf({ id: 1, nodeIds: ['B'] }),
        rowOf({ id: 2, nodeIds: ['A'] }),
        rowOf({ id: 3, nodeIds: ['A'] }),
      ],
      names,
    );

    expect(result.data.map((item) => item.id)).toEqual(['A', 'B']);
  });
});
