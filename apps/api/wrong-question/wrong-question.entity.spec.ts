// 外部依赖
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { WrongQuestionEntity } from './wrong-question.entity.js';

/** 元数据存储 */
const storage = getMetadataArgsStorage();

/**
 * 取某列的选项
 *
 * @param property 属性名
 * @returns 列选项
 */
function columnOf(property: string) {
  return storage.columns.find(
    (item) => item.target === WrongQuestionEntity && item.propertyName === property,
  )?.options;
}

describe('WrongQuestionEntity', () => {
  it('表名带 teach_ 前缀', () => {
    const table = storage.tables.find((item) => item.target === WrongQuestionEntity);
    expect(table?.name).toBe('teach_wrong_questions');
  });

  it('(image_id, seq) 唯一索引保证同一张图重复提交时覆盖而不是新增', () => {
    const index = storage.indices.find(
      (item) => item.name === 'uniq_teach_wrong_questions_seq',
    );

    expect(index?.unique).toBe(true);
    expect(index?.columns).toEqual(['imageId', 'seq']);
  });

  it('image_id 可空 —— 手动录入的题目没有图片', () => {
    // 注：PG 的唯一索引不限制多个 NULL，所以手动录入的题目（image_id 为空）不会互相冲突
    expect(columnOf('imageId')?.nullable).toBe(true);
  });

  it('complete 默认 true，且不完整题目的拦截在服务层', () => {
    expect(columnOf('complete')?.default).toBe(true);
  });

  it('last_review_at 在加载时从字符串转成数字', () => {
    const question = new WrongQuestionEntity();
    question.lastReviewAt = '1700000000000' as unknown as number;
    question.loadNumbers();
    expect(question.lastReviewAt).toBe(1700000000000);
  });

  it('next_review_at 与 last_review_at 一样需要从字符串转成数字', () => {
    const question = new WrongQuestionEntity();
    question.nextReviewAt = '1800000000000' as unknown as number;
    question.loadNumbers();
    expect(question.nextReviewAt).toBe(1800000000000);
  });

  it('从未复习时保持 0', () => {
    const question = new WrongQuestionEntity();
    question.loadNumbers();
    expect(question.lastReviewAt).toBe(0);
    expect(question.nextReviewAt).toBe(0);
  });

  it('复习调度字段的默认值：待复习、零间隔、默认难度系数', () => {
    expect(columnOf('nextReviewAt')?.default).toBe(0);
    expect(columnOf('intervalDays')?.default).toBe(0);
    expect(columnOf('easeFactor')?.default).toBe(2.5);
    expect(columnOf('lapses')?.default).toBe(0);
  });

  it('解析字段：三列有默认值，思维链可空且不设默认数组', () => {
    // 注：空字符串 = 暂无解析，前端显示「解析待补」，不必再判 NULL
    expect(columnOf('errorAnalysis')?.default).toBe('');
    expect(columnOf('solution')?.default).toBe('');
    expect(columnOf('solutionSource')?.default).toBe('agent');
    // 注：intentional NULL —— 空数组会让"没生成"与"生成了但为空"混在一起
    expect(columnOf('thinkingChain')?.nullable).toBe(true);
    expect(columnOf('thinkingChain')?.default).toBeNull();
    expect(columnOf('thinkingChain')?.type).toBe('jsonb');
  });

  it('(student_id, status, next_review_at) 复合索引服务复习取队列', () => {
    const index = storage.indices.find(
      (item) => item.name === 'idx_teach_wrong_questions_due',
    );

    expect(index?.columns).toEqual(['studentId', 'status', 'nextReviewAt']);
  });
});
