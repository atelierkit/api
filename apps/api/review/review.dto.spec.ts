// 外部依赖
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { validationFieldsOf } from '../shared/common/validation.exception.js';
import { ReviewResultDto, ReviewUnmasterDto } from './review.dto.js';

/**
 * 校验一份提交内容
 *
 * @param type DTO 类型
 * @param body 原始请求体
 * @returns 出错字段（去重）
 */
async function fieldsOf(
  type: typeof ReviewResultDto | typeof ReviewUnmasterDto,
  body: unknown,
): Promise<string[]> {
  const dto = plainToInstance(type, body);
  const fields = validationFieldsOf(await validate(dto, { whitelist: true }));
  return [...new Set(fields.map((item) => item.field))];
}

describe('ReviewResultDto', () => {
  it('最小载荷通过', async () => {
    expect(
      await fieldsOf(ReviewResultDto, { grade: 'good', reviewCount: 0 }),
    ).toEqual([]);
  });

  it('三档评分都合法', async () => {
    for (const grade of ['again', 'hard', 'good']) {
      expect(await fieldsOf(ReviewResultDto, { grade, reviewCount: 1 })).toEqual(
        [],
      );
    }
  });

  it('非法评分被拒', async () => {
    expect(
      await fieldsOf(ReviewResultDto, { grade: 'easy', reviewCount: 1 }),
    ).toEqual(['grade']);
  });

  it('缺少复习次数被拒（它是并发守卫，不能缺）', async () => {
    expect(await fieldsOf(ReviewResultDto, { grade: 'good' })).toEqual([
      'reviewCount',
    ]);
  });

  it('负数复习次数被拒', async () => {
    expect(
      await fieldsOf(ReviewResultDto, { grade: 'good', reviewCount: -1 }),
    ).toEqual(['reviewCount']);
  });

  it('字符串数字会被转型（query 与 JSON 两种来源都可用）', async () => {
    const dto = plainToInstance(ReviewResultDto, {
      grade: 'good',
      reviewCount: '3',
    });

    await validate(dto, { whitelist: true });

    expect(dto.reviewCount).toBe(3);
  });
});

describe('ReviewUnmasterDto', () => {
  it('不填原因也通过', async () => {
    expect(await fieldsOf(ReviewUnmasterDto, {})).toEqual([]);
  });

  it('原因超过 200 字被拒', async () => {
    expect(
      await fieldsOf(ReviewUnmasterDto, { note: '还'.repeat(201) }),
    ).toEqual(['note']);
  });

  it('原因不是文本被拒', async () => {
    expect(await fieldsOf(ReviewUnmasterDto, { note: 123 })).toEqual(['note']);
  });
});
