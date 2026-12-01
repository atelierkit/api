// 内部依赖
import {
  QUESTION_CONFIRMED,
  QUESTION_REVIEWING,
  type QuestionStatus,
} from '../wrong-question/wrong-question.constant.js';
import {
  EASE_INIT,
  EASE_MAX,
  EASE_MIN,
  GRADE_AGAIN,
  GRADE_HARD,
  INTERVAL_MAX_DAYS,
  MASTERY_INTERVAL_BASE,
  MASTERY_AUTO_MAX,
  MASTERY_HINT_MIN_INTERVAL,
  MASTERY_HINT_MIN_REVIEWS,
  REVIEW_TZ_OFFSET_MINUTES,
  type ReviewGrade,
} from './review.constant.js';

/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 一条错题当前的调度状态（算法输入） */
export interface ReviewSchedule {
  /** 当前间隔（天），0 表示还没复习过 */
  intervalDays: number;
  /** 难度系数 */
  easeFactor: number;
  /** 掌握度 0–100 */
  mastery: number;
  /** 遗忘次数 */
  lapses: number;
  /** 复习次数 */
  reviewCount: number;
}

/** 一次复习之后的调度结果 */
export interface ScheduledReview {
  /** 新间隔（天） */
  intervalDays: number;
  /** 新难度系数 */
  easeFactor: number;
  /** 新掌握度 */
  mastery: number;
  /** 累计遗忘次数 */
  lapses: number;
  /** 累计复习次数 */
  reviewCount: number;
  /** 本次复习时间（毫秒） */
  lastReviewAt: number;
  /** 下次到期时间（毫秒） */
  nextReviewAt: number;
}

/**
 * 取某个时刻所在“复习日”的 0 点
 *
 * 注：先把时间平移到目标时区（UTC+offset），按整天取整，再平移回 UTC 时间戳。
 * 结果是一个**绝对时间戳**，表示当地 00:00 —— 这样日界与服务器时区无关。
 *
 * @param at 时刻（毫秒）
 * @param offsetMinutes 时区偏移（分钟），默认 +08:00
 * @returns 当地当天 0 点的时间戳
 */
export function startOfDay(
  at: number,
  offsetMinutes: number = REVIEW_TZ_OFFSET_MINUTES,
): number {
  /** 时区偏移毫秒数 */
  const offset = offsetMinutes * 60 * 1000;
  return Math.floor((at + offset) / DAY_MS) * DAY_MS - offset;
}

/**
 * 取“次日 0 点”
 *
 * 注：新确认的题按产品决策**次日到期**，不是立即 —— 刚录完就让孩子重做体验很差。
 *
 * @param at 时刻（毫秒）
 * @param offsetMinutes 时区偏移（分钟）
 * @returns 次日 0 点的时间戳
 */
export function startOfNextDay(
  at: number,
  offsetMinutes: number = REVIEW_TZ_OFFSET_MINUTES,
): number {
  return startOfDay(at, offsetMinutes) + DAY_MS;
}

/**
 * 按间隔算出到期时间
 *
 * @param intervalDays 间隔（天）
 * @param now 当前时刻（毫秒）
 * @returns 到期时间：当天 0 点 + 间隔天数
 */
export function dueAt(intervalDays: number, now: number): number {
  return startOfDay(now) + intervalDays * DAY_MS;
}

/**
 * 判断一道题是否到期
 *
 * 注：`nextReviewAt = 0` 视为**待复习**。历史数据（M4 之前确认的题）与手动解锁都会落到 0，
 * 若把它当成“永不到期”，这些题就再也不会出现在队列里。
 *
 * @param nextReviewAt 到期时间（毫秒）
 * @param now 当前时刻（毫秒）
 * @returns 是否到期
 */
export function isDue(nextReviewAt: number, now: number): boolean {
  return nextReviewAt === 0 || nextReviewAt <= now;
}

/** 把难度系数夹到合法区间 */
function clampEase(ease: number): number {
  return Math.min(EASE_MAX, Math.max(EASE_MIN, ease));
}

/** 把间隔夹到 1–180 天 */
function clampInterval(days: number): number {
  return Math.min(INTERVAL_MAX_DAYS, Math.max(1, Math.round(days)));
}

/** 由间隔折算掌握度，注：30 天对应 100，封顶 99 */
function masteryOfInterval(intervalDays: number): number {
  return Math.min(
    MASTERY_AUTO_MAX,
    Math.round((intervalDays / MASTERY_INTERVAL_BASE) * 100),
  );
}

/**
 * 计算一次复习之后的调度（纯函数）
 *
 * 规则（见 M4 方案）：
 * - `again`：间隔回到 1 天，难度系数 −0.20，遗忘次数 +1，掌握度 −25（不低于 0）；
 * - `hard`：间隔 ×1.2（至少 1 天），难度系数 −0.15，掌握度不变；
 * - `good`：首次 1 天、第二次 3 天，之后 ×难度系数；掌握度取“原值与按间隔折算的较大者”。
 *
 * 注 1：`good` 的掌握度只升不降 —— 复习一次就把原有的掌握度打回原点，
 * 会让家长看到的数字频繁跳变，反而失去参考价值。
 * 注 2：间隔与掌握度都在这里封顶，服务层不再重复夹取。
 *
 * @param state 当前调度状态
 * @param grade 本次评分
 * @param now 本次复习时刻（毫秒）
 * @returns 新的调度结果
 */
export function nextSchedule(
  state: ReviewSchedule,
  grade: ReviewGrade,
  now: number,
): ScheduledReview {
  /** 当前间隔，注：负数视为 0（历史脏数据兜底） */
  const prev = Math.max(0, Math.round(state.intervalDays));
  /** 当前难度系数，注：脏数据（NaN / 超界）先回落到初值再夹区间 —— 不能把 NaN 写进库 */
  const ease = clampEase(
    Number.isFinite(state.easeFactor) ? state.easeFactor : EASE_INIT,
  );

  if (grade === GRADE_AGAIN) {
    /** 新间隔 */
    const intervalDays = 1;
    return {
      intervalDays,
      easeFactor: clampEase(ease - 0.2),
      mastery: Math.max(0, state.mastery - 25),
      lapses: state.lapses + 1,
      reviewCount: state.reviewCount + 1,
      lastReviewAt: now,
      nextReviewAt: dueAt(intervalDays, now),
    };
  }

  if (grade === GRADE_HARD) {
    /** 新间隔，注：首次（prev=0）不能乘出 0，至少 1 天 */
    const intervalDays = clampInterval(prev === 0 ? 1 : prev * 1.2);
    return {
      intervalDays,
      easeFactor: clampEase(ease - 0.15),
      mastery: Math.min(MASTERY_AUTO_MAX, Math.max(0, state.mastery)),
      lapses: state.lapses,
      reviewCount: state.reviewCount + 1,
      lastReviewAt: now,
      nextReviewAt: dueAt(intervalDays, now),
    };
  }

  // good
  /** 新间隔：首次 1 天、第二次 3 天，之后按难度系数增长 */
  const intervalDays = clampInterval(
    prev === 0 ? 1 : prev === 1 ? 3 : prev * ease,
  );
  return {
    intervalDays,
    easeFactor: clampEase(ease),
    mastery: Math.max(
      state.mastery,
      masteryOfInterval(intervalDays),
    ),
    lapses: state.lapses,
    reviewCount: state.reviewCount + 1,
    lastReviewAt: now,
    nextReviewAt: dueAt(intervalDays, now),
  };
}

/**
 * 是否满足「可以标记掌握了」的提示条件
 *
 * 注：这里用 `lapses = 0` 近似“一直记得住” —— 没有单独的连续计数列，
 * 一旦遗忘过就不再提示，直到间隔重新长回 14 天。提示只是建议，标记仍需人工二次确认。
 *
 * @param schedule 当前调度状态
 * @returns 是否提示可标记掌握
 */
export function masteryHintOf(schedule: ReviewSchedule): boolean {
  return (
    schedule.intervalDays >= MASTERY_HINT_MIN_INTERVAL &&
    schedule.lapses === 0 &&
    schedule.reviewCount >= MASTERY_HINT_MIN_REVIEWS
  );
}

/**
 * 复习后的题目状态
 *
 * 注：首次复习把 `confirmed` 推进到 `reviewing`；其余状态原样返回 ——
 * `mastered` 不允许直接复习（服务层 409），`discarded` 更不会进队列。
 *
 * @param status 当前状态
 * @returns 复习后的状态
 */
export function statusAfterReview(status: QuestionStatus): QuestionStatus {
  return status === QUESTION_CONFIRMED ? QUESTION_REVIEWING : status;
}

/**
 * 空调度（撤销掌握时重置）
 *
 * 注：`reviewCount` 与 `lapses` 是历史统计，重置掌握不清零；
 * 间隔与到期时间归零，题目重新回到“待复习”。
 *
 * @returns 重置用的调度字段
 */
export function resetSchedule(): {
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: number;
} {
  return { intervalDays: 0, easeFactor: EASE_INIT, nextReviewAt: 0 };
}
