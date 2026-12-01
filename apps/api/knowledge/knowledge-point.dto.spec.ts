// 外部依赖
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { validationFieldsOf } from '../shared/common/validation.exception.js';
import {
  KnowledgePointCreateDto,
  KnowledgePointQueryDto,
  KnowledgePointUpdateDto,
} from './knowledge-point.dto.js';

/**
 * 校验一份提交内容
 *
 * @param type DTO 类型
 * @param body 原始请求体
 * @returns 逐字段原因
 */
async function fieldsOf(
  type:
    | typeof KnowledgePointCreateDto
    | typeof KnowledgePointUpdateDto
    | typeof KnowledgePointQueryDto,
  body: unknown,
) {
  const dto = plainToInstance(type, body);
  return validationFieldsOf(await validate(dto, { whitelist: true }));
}

/**
 * 取字段名集合
 *
 * @param body 原始请求体
 * @returns 出错字段
 */
async function createFieldsOf(body: unknown): Promise<string[]> {
  const fields = await fieldsOf(KnowledgePointCreateDto, body);
  return [...new Set(fields.map((item) => item.field))];
}

describe('KnowledgePointCreateDto', () => {
  it('最小载荷通过（编码 + 名称）', async () => {
    expect(
      await fieldsOf(KnowledgePointCreateDto, {
        id: 'math-g8-linear',
        name: '一元一次方程',
      }),
    ).toEqual([]);
  });

  it('编码被归一化为小写并去空白（不留两套大小写不同的编码）', async () => {
    const dto = plainToInstance(KnowledgePointCreateDto, {
      id: '  Math-G8-Linear  ',
      name: '一元一次方程',
    });

    expect(dto.id).toBe('math-g8-linear');
  });

  it.each(['一元一次方程', 'math g8', 'math_g8', 'math--g8', '-math'])(
    '非法编码 %s 被拒',
    async (id) => {
      expect(await createFieldsOf({ id, name: '名称' })).toEqual(['id']);
    },
  );

  it('编码超过 64 字符被拒', async () => {
    expect(await createFieldsOf({ id: 'a'.repeat(65), name: '名称' })).toEqual([
      'id',
    ]);
  });

  it('名称全空白被拒', async () => {
    expect(await createFieldsOf({ id: 'kp-1', name: '   ' })).toEqual(['name']);
  });

  it('别名逐项去空白并丢弃空项', async () => {
    const dto = plainToInstance(KnowledgePointCreateDto, {
      id: 'kp-1',
      name: '名称',
      aliases: ['  第3章 一元一次方程 ', '   ', '方程'],
    });

    expect(dto.aliases).toEqual(['第3章 一元一次方程', '方程']);
  });

  it('排序不能为负', async () => {
    expect(
      await createFieldsOf({ id: 'kp-1', name: '名称', sort: -1 }),
    ).toEqual(['sort']);
  });
});

describe('KnowledgePointUpdateDto', () => {
  it('空载荷通过（PATCH 语义）', async () => {
    expect(await fieldsOf(KnowledgePointUpdateDto, {})).toEqual([]);
  });

  it('编码不可改（传了也被白名单剥掉）', async () => {
    const dto = plainToInstance(KnowledgePointUpdateDto, {
      name: '新名字',
      id: 'kp-2',
    });
    await validate(dto, { whitelist: true });

    // 注：题目 node_ids 存的是编码，改它会让历史题目悬空 —— 要换编码就新建 + 停用旧的
    expect(dto).not.toHaveProperty('id');
  });

  it('停用是 status=false，不是删行', async () => {
    const dto = plainToInstance(KnowledgePointUpdateDto, { status: 'false' });

    expect(dto.status).toBe(false);
    expect(await validate(dto, { whitelist: true })).toEqual([]);
  });
});

describe('KnowledgePointQueryDto', () => {
  it('空查询通过', async () => {
    expect(await fieldsOf(KnowledgePointQueryDto, {})).toEqual([]);
  });

  it('分页参数从查询串转成整数', async () => {
    const dto = plainToInstance(KnowledgePointQueryDto, { pi: '2', ps: '5' });

    expect(dto.pi).toBe(2);
    expect(dto.ps).toBe(5);
  });

  it('status 支持 true / false 字符串', async () => {
    const on = plainToInstance(KnowledgePointQueryDto, { status: 'true' });
    const off = plainToInstance(KnowledgePointQueryDto, { status: 'false' });

    expect(on.status).toBe(true);
    expect(off.status).toBe(false);
  });
});
