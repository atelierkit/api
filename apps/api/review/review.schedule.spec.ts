// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import {
  QUESTION_CONFIRMED,
  QUESTION_DISCARDED,
  QUESTION_MASTERED,
  QUESTION_REVIEWING,
} from '../wrong-question/wrong-question.constant.js';
import {
  EASE_INIT,
  EASE_MAX,
  EASE_MIN,
  GRADE_AGAIN,
  GRADE_GOOD,
  GRADE_HARD,
  INTERVAL_MAX_DAYS,
  MASTERY_AUTO_MAX,
} from './review.constant.js';
import {
  dueAt,
  isDue,
  masteryHintOf,
  nextSchedule,
  resetSchedule,
  startOfDay,
  startOfNextDay,
  statusAfterReview,
  type ReviewSchedule,
} from './review.schedule.js';

/** 一天毫秒数 */
const DAY = 24 * 60 * 60 * 1000;
/** 测试时刻：2026-11-28 10:00 +08:00 */
const NOW = Date.UTC(2026, 10, 28, 2, 0, 0);
/** 当地当天 0 点：2026-11-28 00:00 +08:00 */
const TODAY = Date.UTC(2026, 10, 27, 16, 0, 0);
/** 次日 0 点 */
const TOMORROW = TODAY + DAY;

/** 构造调度状态 */
function stateOf(patch: Partial<ReviewSchedule> = {}): ReviewSchedule {
  return {
    intervalDays: 0,
    easeFactor: EASE_INIT,
    mastery: 0,
    lapses: 0,
    reviewCount: 0,
    ...patch,
  };
}

describe('startOfDay', () => {
  it('按 +08:00 计算日界，而不是服务器本地时区', () => {
    expect(startOfDay(NOW)).toBe(TODAY);
  });

  it('UTC 晚上 8 点已经属于次日（+08:00）', () => {
    // 2026-11-27T20:00Z = 2026-11-28 04:00 +08:00
    expect(startOfDay(Date.UTC(2026, 10, 27, 20, 0, 0))).toBe(TODAY);
  });

  it('偏移为 0 时按 UTC 取整', () => {
    expect(startOfDay(Date.UTC(2026, 10, 28, 23, 59, 0), 0)).toBe(
      Date.UTC(2026, 10, 28, 0, 0, 0),
    );
  });

  it('次日 0 点恰好比当天 0 点晚一天', () => {
    expect(startOfNextDay(NOW)).toBe(TOMORROW);
  });
});

describe('dueAt / isDue', () => {
  it('到期时间对齐当地 0 点，而不是 now + 24h', () => {
    expect(dueAt(1, NOW)).toBe(TOMORROW);
    expect(dueAt(3, NOW)).toBe(TODAY + 3 * DAY);
  });

  it('0 视为待复习 —— 历史数据不能永远不出队', () => {
    expect(isDue(0, NOW)).toBe(true);
  });

  it('到期时刻含边界', () => {
    expect(isDue(NOW, NOW)).toBe(true);
    expect(isDue(NOW + 1, NOW)).toBe(false);
  });
});

describe('nextSchedule：good', () => {
  it('首次记住：1 天、难度系数不变、掌握度按间隔折算', () => {
    const result = nextSchedule(stateOf(), GRADE_GOOD, NOW);

    expect(result.intervalDays).toBe(1);
    expect(result.easeFactor).toBe(EASE_INIT);
    expect(result.mastery).toBe(3);
    expect(result.reviewCount).toBe(1);
    expect(result.lastReviewAt).toBe(NOW);
    expect(result.nextReviewAt).toBe(TOMORROW);
  });

  it('第二次记住：固定 3 天（不从 1×2.5 算）', () => {
    const result = nextSchedule(stateOf({ intervalDays: 1 }), GRADE_GOOD, NOW);

    expect(result.intervalDays).toBe(3);
    expect(result.mastery).toBe(10);
  });

  it('第三次之后按难度系数增长', () => {
    const result = nextSchedule(stateOf({ intervalDays: 3 }), GRADE_GOOD, NOW);

    // 3 × 2.5 = 7.5 → 8
    expect(result.intervalDays).toBe(8);
    expect(result.mastery).toBe(27);
  });

  it('掌握度只升不降', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 1, mastery: 80 }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.mastery).toBe(80);
  });

  it('间隔封顶 180 天', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 100, easeFactor: EASE_MAX }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.intervalDays).toBe(INTERVAL_MAX_DAYS);
    expect(result.nextReviewAt).toBe(TODAY + INTERVAL_MAX_DAYS * DAY);
  });

  it('掌握度封顶 99，100 只留给人工标记', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 100 }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.mastery).toBe(MASTERY_AUTO_MAX);
  });
});

describe('nextSchedule：again', () => {
  it('间隔回到 1 天、难度系数 −0.2、遗忘次数 +1、掌握度 −25', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 20, mastery: 60, lapses: 1 }),
      GRADE_AGAIN,
      NOW,
    );

    expect(result.intervalDays).toBe(1);
    expect(result.easeFactor).toBeCloseTo(2.3, 5);
    expect(result.mastery).toBe(35);
    expect(result.lapses).toBe(2);
    expect(result.nextReviewAt).toBe(TOMORROW);
  });

  it('掌握度不会减到负数', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 5, mastery: 10 }),
      GRADE_AGAIN,
      NOW,
    );

    expect(result.mastery).toBe(0);
  });

  it('难度系数有下限 1.3', () => {
    const result = nextSchedule(
      stateOf({ easeFactor: EASE_MIN }),
      GRADE_AGAIN,
      NOW,
    );

    expect(result.easeFactor).toBe(EASE_MIN);
  });
});

describe('nextSchedule：hard', () => {
  it('首次模糊：1 天', () => {
    const result = nextSchedule(stateOf(), GRADE_HARD, NOW);

    expect(result.intervalDays).toBe(1);
    expect(result.easeFactor).toBeCloseTo(2.35, 5);
    expect(result.mastery).toBe(0);
  });

  it('已有间隔时 ×1.2，掌握度不变', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 10, mastery: 40 }),
      GRADE_HARD,
      NOW,
    );

    expect(result.intervalDays).toBe(12);
    expect(result.easeFactor).toBeCloseTo(2.35, 5);
    expect(result.mastery).toBe(40);
    expect(result.lapses).toBe(0);
  });

  it('难度系数不低于 1.3', () => {
    const result = nextSchedule(
      stateOf({ easeFactor: 1.35 }),
      GRADE_HARD,
      NOW,
    );

    expect(result.easeFactor).toBe(EASE_MIN);
  });
});

describe('nextSchedule：脏数据兜底', () => {
  it('负间隔按 0 处理，不会算出 0 天', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: -5 }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.intervalDays).toBe(1);
  });

  it('非有限难度系数回落到初值，而不是把 NaN 写进库', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 4, easeFactor: Number.NaN }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.easeFactor).toBe(EASE_INIT);
    expect(result.intervalDays).toBe(10);
  });

  it('超界难度系数先夹回上限再参与计算', () => {
    const result = nextSchedule(
      stateOf({ intervalDays: 4, easeFactor: 9 }),
      GRADE_GOOD,
      NOW,
    );

    expect(result.easeFactor).toBe(EASE_MAX);
    expect(result.intervalDays).toBe(11);
  });
});

describe('masteryHintOf', () => {
  it('间隔 ≥14 天、从未遗忘、复习 ≥3 次时提示', () => {
    expect(
      masteryHintOf({ intervalDays: 14, easeFactor: 2.5, mastery: 47, lapses: 0, reviewCount: 3 }),
    ).toBe(true);
  });

  it('间隔不足不提示', () => {
    expect(
      masteryHintOf({ intervalDays: 13, easeFactor: 2.5, mastery: 43, lapses: 0, reviewCount: 3 }),
    ).toBe(false);
  });

  it('遗忘过就不提示', () => {
    expect(
      masteryHintOf({ intervalDays: 20, easeFactor: 2.5, mastery: 66, lapses: 1, reviewCount: 5 }),
    ).toBe(false);
  });

  it('复习次数不足不提示', () => {
    expect(
      masteryHintOf({ intervalDays: 20, easeFactor: 2.5, mastery: 66, lapses: 0, reviewCount: 2 }),
    ).toBe(false);
  });
});

describe('statusAfterReview', () => {
  it('首次复习把 confirmed 推进到 reviewing', () => {
    expect(statusAfterReview(QUESTION_CONFIRMED)).toBe(QUESTION_REVIEWING);
  });

  it('其余状态原样返回', () => {
    expect(statusAfterReview(QUESTION_REVIEWING)).toBe(QUESTION_REVIEWING);
    expect(statusAfterReview(QUESTION_MASTERED)).toBe(QUESTION_MASTERED);
    expect(statusAfterReview(QUESTION_DISCARDED)).toBe(QUESTION_DISCARDED);
  });
});

describe('resetSchedule', () => {
  it('撤销掌握后回到待复习，难度系数回初值', () => {
    expect(resetSchedule()).toEqual({
      intervalDays: 0,
      easeFactor: EASE_INIT,
      nextReviewAt: 0,
    });
  });
});
