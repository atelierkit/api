// 外部依赖
import { describe, expect, it } from 'vitest';
// 内部依赖
import type { QuestionItemDto } from './wrong-question.dto.js';
import {
  duplicateSeqFieldsOf,
  isUniqueViolation,
  questionContentOf,
  questionInsertOf,
  questionUpdateOf,
  splitByComplete,
} from './wrong-question.util.js';

/**
 * 造一道题
 *
 * @param partial 覆盖字段
 * @returns 题目
 */
function itemOf(partial: Partial<QuestionItemDto> = {}): QuestionItemDto {
  return {
    seq: 1,
    type: 'fill',
    stem: '解方程 x²=1',
    complete: true,
    ...partial,
  };
}

/** 写入上下文 */
const context = { imageId: 7, studentId: 3, reqId: 88, at: 1700000000000 };

describe('duplicateSeqFieldsOf', () => {
  it('题号各不相同 → 没有逐字段原因', () => {
    expect(
      duplicateSeqFieldsOf([itemOf({ seq: 1 }), itemOf({ seq: 2 })]),
    ).toEqual([]);
  });

  it('同一批里题号重复 → 指向后出现的那一项，并说出与第几项撞了', () => {
    // 注：不能放过 —— 唯一索引会让后写的覆盖先写的，两道不同的题只剩一道且不报错
    const fields = duplicateSeqFieldsOf([
      itemOf({ seq: 1 }),
      itemOf({ seq: 2 }),
      itemOf({ seq: 1 }),
    ]);

    expect(fields).toEqual([
      { field: 'items.2.seq', reason: '题号 1 与第 1 项重复' },
    ]);
  });

  it('三处相同题号 → 每一处都报（agent 要能一次看全）', () => {
    const fields = duplicateSeqFieldsOf([
      itemOf({ seq: 4 }),
      itemOf({ seq: 4 }),
      itemOf({ seq: 4 }),
    ]);

    expect(fields.map((field) => field.field)).toEqual([
      'items.1.seq',
      'items.2.seq',
    ]);
  });
});

describe('splitByComplete', () => {
  it('按题干完整性拆开，两边都保序', () => {
    const { accepted, skipped } = splitByComplete([
      itemOf({ seq: 1 }),
      itemOf({ seq: 2, complete: false }),
      itemOf({ seq: 3 }),
    ]);

    expect(accepted.map((item) => item.seq)).toEqual([1, 3]);
    expect(skipped.map((item) => item.seq)).toEqual([2]);
  });

  it('整页都要重拍时 accepted 为空', () => {
    const { accepted, skipped } = splitByComplete([
      itemOf({ seq: 1, complete: false }),
    ]);

    expect(accepted).toEqual([]);
    expect(skipped).toHaveLength(1);
  });
});

describe('questionContentOf', () => {
  it('可选字段缺省时与实体列默认值一致', () => {
    expect(questionContentOf(itemOf())).toEqual({
      type: 'fill',
      stem: '解方程 x²=1',
      stemLatex: '',
      options: null,
      answer: '',
      studentAnswer: '',
      answerStruck: false,
      complete: true,
      verdict: 'unknown',
      nodeIds: [],
      causeTags: [],
      difficulty: 3,
      confidence: 0,
    });
  });

  it('给了值就用给的值（含选择题选项与知识点）', () => {
    expect(
      questionContentOf(
        itemOf({
          type: 'choice',
          options: [
            { key: 'A', text: '1' },
            { key: 'B', text: '-1' },
          ],
          answer: 'C',
          studentAnswer: 'D',
          answerStruck: true,
          verdict: 'wrong',
          nodeIds: ['node-1'],
          causeTags: ['calc'],
          difficulty: 4,
          confidence: 0.42,
        }),
      ),
    ).toMatchObject({
      type: 'choice',
      options: [
        { key: 'A', text: '1' },
        { key: 'B', text: '-1' },
      ],
      answer: 'C',
      answerStruck: true,
      verdict: 'wrong',
      nodeIds: ['node-1'],
      causeTags: ['calc'],
      difficulty: 4,
      confidence: 0.42,
    });
  });
});

describe('questionInsertOf', () => {
  it('身份来自入参（Key 决定），状态是 draft，审计记 create', () => {
    const values = questionInsertOf(itemOf({ seq: 5 }), context);

    expect(values).toMatchObject({
      studentId: 3,
      imageId: 7,
      seq: 5,
      status: 'draft',
      create: { userId: 0, at: 1700000000000 },
      update: {
        userId: 0,
        operate: 'create',
        operateId: 0,
        reqId: 88,
        at: 1700000000000,
      },
    });
  });
});

describe('questionUpdateOf', () => {
  it('覆盖内容列，但**不碰**学习进度列', () => {
    const values = questionUpdateOf(itemOf({ stem: '改过的题干' }), context);

    expect(values).toMatchObject({
      stem: '改过的题干',
      update: { operate: 'update', reqId: 88, at: 1700000000000 },
    });
    // 注：重跑同一张图会把已 confirmed / mastered 的题打回 draft，进度凭空消失
    for (const column of [
      'status',
      'mastery',
      'masterySource',
      'reviewCount',
      'lastReviewAt',
    ]) {
      expect(Object.keys(values)).not.toContain(column);
    }
    // 身份与幂等键同理：覆盖既有行时不能再写
    for (const column of ['studentId', 'imageId', 'seq']) {
      expect(Object.keys(values)).not.toContain(column);
    }
  });
});

describe('isUniqueViolation', () => {
  it('认 PG 的 23505，其它错误一律不认', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ code: '08006' })).toBe(false);
    expect(isUniqueViolation(new Error('连接中断'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
