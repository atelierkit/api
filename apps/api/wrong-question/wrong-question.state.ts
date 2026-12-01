// 内部依赖
import {
  QUESTION_CONFIRMED,
  QUESTION_DISCARDED,
  QUESTION_DRAFT,
  QUESTION_REVIEWING,
  type QuestionStatus,
} from './wrong-question.constant.js';

/** 可对一道题执行的状态动作 */
export type QuestionAction = 'confirm' | 'discard';

/** 一次状态动作的判定结果 */
export interface TransitionPlan {
  /**
   * 目标状态
   *
   * 注：`null` 表示**无需变更**（当前状态已经是动作完成后的样子），调用方应把它
   * 当作幂等成功返回当前数据，而不是当成错误。
   */
  next: QuestionStatus | null;
  /** 冲突原因；`null` 表示可以执行 */
  conflict: string | null;
}

/**
 * 某个动作允许从哪些状态发起（用于 UPDATE 的并发守卫）
 *
 * 注：与 `planTransition` 必须成对维护 —— 前者决定"能不能做"，这里决定
 * "写的时候还允不允许改"。两条 UPDATE 之间的窗口里状态可能已被别人改掉，
 * 守卫条件带上来源状态，`affected = 0` 就是并发冲突的证据。
 *
 * @param action 状态动作
 * @returns 允许的来源状态
 */
export function sourceStatusesOf(action: QuestionAction): QuestionStatus[] {
  return action === 'confirm'
    ? [QUESTION_DRAFT]
    : [QUESTION_DRAFT, QUESTION_CONFIRMED, QUESTION_REVIEWING];
}

/**
 * 规划一次状态迁移（纯函数）
 *
 * 状态机见设计 §4：
 * ```
 * draft ──confirm──▶ confirmed ──▶ reviewing ──▶ mastered
 *   │                    │
 *   └──discard──▶ discarded ◀──discard──┘
 * ```
 * 三条判定：
 * 1. `confirm` 只能从 `draft` 发起；已是 `confirmed` / `reviewing` / `mastered`
 *    的题视为"已确认过"，幂等返回（`next = null`）；
 * 2. `discard` 可以从 `draft` / `confirmed` / **`reviewing`** 发起。
 *    设计原文只有 `draft` / `confirmed`，但那样会留下一个死结：题只要复习过一次就永远无法移除，
 *    误录的题只能靠“标记掌握”来消音，反而污染掌握度统计。
 *    `mastered` 仍不允许丢弃 —— 它是人工确认过的结论，要停复习先撤销掌握；
 * 3. 已 `discarded` 的题对两个动作都幂等。
 *
 * @param status 当前状态
 * @param action 状态动作
 * @returns 迁移计划
 */
export function planTransition(
  status: QuestionStatus,
  action: QuestionAction,
): TransitionPlan {
  if (action === 'confirm') {
    if (status === QUESTION_DRAFT) {
      return { next: QUESTION_CONFIRMED, conflict: null };
    }
    if (status === QUESTION_DISCARDED) {
      return { next: null, conflict: '题目已丢弃，无法确认' };
    }
    return { next: null, conflict: null };
  }

  if (status === QUESTION_DISCARDED) {
    return { next: null, conflict: null };
  }
  if (
    status === QUESTION_DRAFT ||
    status === QUESTION_CONFIRMED ||
    status === QUESTION_REVIEWING
  ) {
    return { next: QUESTION_DISCARDED, conflict: null };
  }
  return { next: null, conflict: '题目已掌握，如需丢弃请先撤销掌握' };
}
