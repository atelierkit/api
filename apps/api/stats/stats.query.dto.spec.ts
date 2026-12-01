// 外部依赖
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { validationFieldsOf } from '../shared/common/validation.exception.js';
import {
  STATS_DAYS_MAX,
  StatsKnowledgeQueryDto,
  StatsOverviewQueryDto,
} from './stats.query.dto.js';

/**
 * 校验一份查询参数
 *
 * @param type DTO 类型
 * @param body 原始查询参数
 * @returns 出错字段（去重）
 */
async function fieldsOf(
  type: typeof StatsOverviewQueryDto | typeof StatsKnowledgeQueryDto,
  body: unknown,
): Promise<string[]> {
  const dto = plainToInstance(type, body);
  const fields = validationFieldsOf(await validate(dto, { whitelist: true }));
  return [...new Set(fields.map((item) => item.field))];
}

describe('StatsOverviewQueryDto', () => {
  it('空参数通过（默认 7 天）', async () => {
    expect(await fieldsOf(StatsOverviewQueryDto, {})).toEqual([]);
  });

  it('字符串数字被转型（query 参数天然是字符串）', async () => {
    const dto = plainToInstance(StatsOverviewQueryDto, {
      studentId: '2',
      days: '30',
    });

    await validate(dto, { whitelist: true });

    expect(dto.studentId).toBe(2);
    expect(dto.days).toBe(30);
  });

  it('天数越界被拒', async () => {
    expect(await fieldsOf(StatsOverviewQueryDto, { days: 0 })).toEqual(['days']);
    expect(
      await fieldsOf(StatsOverviewQueryDto, { days: STATS_DAYS_MAX + 1 }),
    ).toEqual(['days']);
  });

  it('学生ID不是整数被拒', async () => {
    expect(await fieldsOf(StatsOverviewQueryDto, { studentId: 'abc' })).toEqual([
      'studentId',
    ]);
  });
});

describe('StatsKnowledgeQueryDto', () => {
  it('空参数通过', async () => {
    expect(await fieldsOf(StatsKnowledgeQueryDto, {})).toEqual([]);
  });

  it('学生ID可以是字符串数字', async () => {
    const dto = plainToInstance(StatsKnowledgeQueryDto, { studentId: '3' });

    await validate(dto, { whitelist: true });

    expect(dto.studentId).toBe(3);
  });
});
