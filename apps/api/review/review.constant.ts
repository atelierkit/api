/**
 * 复习评分只留三档（忘记 / 模糊 / 记住）
 *
 * 注：四档 SM-2 的「太简单」在这里没有价值 —— 错题本来就不该“太简单”，
 * 多一档只会让孩子每天多做一次无意义的判断。
 */
/** 忘记了：间隔回到 1 天，难度系数下调 */
export const GRADE_AGAIN = 'again';
/** 有点模糊：间隔小幅增长，难度系数略降 */
export const GRADE_HARD = 'hard';
/** 记住了：间隔按难度系数增长 */
export const GRADE_GOOD = 'good';
/** 复习评分取值 */
export const REVIEW_GRADES = [GRADE_AGAIN, GRADE_HARD, GRADE_GOOD] as const;
/** 复习评分 */
export type ReviewGrade = (typeof REVIEW_GRADES)[number];

/**
 * 复习日界使用的时区偏移（分钟）
 *
 * 注：固定 `+08:00` 而不是读服务器时区 —— 容器默认 UTC，按本地时间算日界会整体错一天
 * （23:30 录的题会被算到“昨天”）。中国不实行夏令时，固定偏移是安全的。
 */
export const REVIEW_TZ_OFFSET_MINUTES = 480;

/** 难度系数初值，注：与表默认值一致；撤销掌握时也回到这个值 */
export const EASE_INIT = 2.5;
/** 难度系数下限，注：低于它间隔几乎不增长，题永远出不去 */
export const EASE_MIN = 1.3;
/** 难度系数上限，注：高于它一次「记住了」就能把间隔推到几个月 */
export const EASE_MAX = 2.8;
/** 单次间隔上限（天） */
export const INTERVAL_MAX_DAYS = 180;
/** 掌握度按“间隔 / 该天数”折算，注：30 天对应 100 */
export const MASTERY_INTERVAL_BASE = 30;
/** 自动推算的掌握度上限，注：100 只留给人工标记 */
export const MASTERY_AUTO_MAX = 99;
/** 提示「可以标记掌握了」的最小间隔（天） */
export const MASTERY_HINT_MIN_INTERVAL = 14;
/** 提示「可以标记掌握了」的最小复习次数 */
export const MASTERY_HINT_MIN_REVIEWS = 3;
