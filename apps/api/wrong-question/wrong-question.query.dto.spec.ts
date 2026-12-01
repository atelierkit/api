// 外部依赖
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { validationFieldsOf } from '../shared/common/validation.exception.js';
import { WrongQuestionQueryDto } from './wrong-question.query.dto.js';

/**
 * 校验一份查询串
 *
 * @param query 原始查询串（值都是字符串）
 * @returns 逐字段原因
 */
async function fieldsOf(query: unknown) {
  const dto = plainToInstance(WrongQuestionQueryDto, query);
  return validationFieldsOf(await validate(dto, { whitelist: true }));
}

describe('WrongQuestionQueryDto', () => {
  it('空查询通过（全部字段可选）', async () => {
    expect(await fieldsOf({})).toEqual([]);
  });

  it('分页参数从查询串（字符串）转成整数', async () => {
    const dto = plainToInstance(WrongQuestionQueryDto, {
      pi: '2',
      ps: '10',
      studentId: '3',
    });

    expect(dto.pi).toBe(2);
    expect(dto.ps).toBe(10);
    expect(dto.studentId).toBe(3);
  });

  it('合法取值通过', async () => {
    expect(
      await fieldsOf({
        status: 'draft',
        verdict: 'wrong',
        keyword: '分数',
      }),
    ).toEqual([]);
  });

  it('非法状态报错（拼错一个字母不该静默变成"查全部"）', async () => {
    const fields = await fieldsOf({ status: 'confrimed' });

    expect(fields.map((item) => item.field)).toEqual(['status']);
  });

  it('非法判定报错', async () => {
    const fields = await fieldsOf({ verdict: 'yes' });

    expect(fields.map((item) => item.field)).toEqual(['verdict']);
  });

  it('页码小于 1 报错（0 与负数都是无效页）', async () => {
    expect((await fieldsOf({ pi: '0' })).map((item) => item.field)).toEqual([
      'pi',
    ]);
    expect((await fieldsOf({ pi: '-1' })).map((item) => item.field)).toEqual([
      'pi',
    ]);
  });

  it('关键字超过 50 字报错', async () => {
    const fields = await fieldsOf({ keyword: '字'.repeat(51) });

    expect(fields.map((item) => item.field)).toEqual(['keyword']);
  });

  it('草稿开关接受字符串 true/false', async () => {
    const dto = plainToInstance(WrongQuestionQueryDto, { draft: 'false' });

    expect(dto.draft).toBe(false);
    expect(await fieldsOf({ draft: 'false' })).toEqual([]);
  });

  it('草稿开关取值不合法时报错', async () => {
    const fields = await fieldsOf({ draft: 'maybe' });

    expect(fields.map((item) => item.field)).toEqual(['draft']);
  });

  it('知识点编码过长报错', async () => {
    const fields = await fieldsOf({ nodeId: 'a'.repeat(65) });

    expect(fields.map((item) => item.field)).toEqual(['nodeId']);
  });
});
