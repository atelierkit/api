// 外部依赖
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { validationFieldsOf } from '../shared/common/validation.exception.js';
import {
  QuestionBatchDto,
  WrongQuestionDiscardDto,
  WrongQuestionUpdateDto,
} from './wrong-question.dto.js';
import { QUESTION_BATCH_MAX } from './wrong-question.constant.js';

/**
 * 校验一份提交内容
 *
 * @param body 原始请求体
 * @returns 逐字段原因
 */
async function fieldsOf(body: unknown) {
  const dto = plainToInstance(QuestionBatchDto, body);
  return validationFieldsOf(await validate(dto, { whitelist: true }));
}

/**
 * 造一道合法的题
 *
 * @param partial 覆盖字段
 * @returns 请求体里的一道题
 */
function itemOf(
  partial: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    seq: 1,
    type: 'fill',
    stem: '解方程 x²=1',
    complete: true,
    ...partial,
  };
}

describe('QuestionBatchDto', () => {
  it('最小合法载荷通过', async () => {
    expect(await fieldsOf({ items: [itemOf()] })).toEqual([]);
  });

  it('完整载荷通过（含选择题选项与全部可选字段）', async () => {
    expect(
      await fieldsOf({
        items: [
          itemOf({
            type: 'choice',
            stemLatex: 'x^2=1',
            options: [
              { key: 'A', text: '1' },
              { key: 'B', text: '-1' },
            ],
            answer: 'C',
            studentAnswer: 'D',
            answerStruck: true,
            verdict: 'wrong',
            nodeIds: ['node-1'],
            causeTags: ['calc', 'careless'],
            difficulty: 4,
            confidence: 0.42,
          }),
        ],
      }),
    ).toEqual([]);
  });

  it('嵌套错误带下标路径 —— agent 靠 items.0.stem 定位到具体一项', async () => {
    const fields = await fieldsOf({ items: [itemOf({ stem: '   ' })] });

    expect(fields.map((field) => field.field)).toContain('items.0.stem');
    expect(fields.some((field) => field.reason.includes('题干不能为空'))).toBe(
      true,
    );
  });

  it('第二项出错时路径是 items.1.*，不是 items', async () => {
    const fields = await fieldsOf({
      items: [itemOf({ seq: 1 }), itemOf({ seq: 2, type: 'essay' })],
    });

    expect(fields).toHaveLength(1);
    expect(fields[0].field).toBe('items.1.type');
  });

  it('complete 必填 —— 缺了不能默默当"完整"入库', async () => {
    const fields = await fieldsOf({
      items: [{ seq: 1, type: 'fill', stem: '题干' }],
    });

    expect(fields.map((field) => field.field)).toContain('items.0.complete');
  });

  it('题号必须从 1 开始且是整数', async () => {
    expect(
      (await fieldsOf({ items: [itemOf({ seq: 0 })] })).map((f) => f.field),
    ).toContain('items.0.seq');
    expect(
      (await fieldsOf({ items: [itemOf({ seq: 1.5 })] })).map((f) => f.field),
    ).toContain('items.0.seq');
    // 注：字符串数字是宽容的（agent 偶尔把数字写成字符串），要能转过去
    expect(await fieldsOf({ items: [itemOf({ seq: '3' })] })).toEqual([]);
  });

  it('难度与置信度有区间', async () => {
    expect(
      (await fieldsOf({ items: [itemOf({ difficulty: 6 })] })).map(
        (f) => f.field,
      ),
    ).toContain('items.0.difficulty');
    expect(
      (await fieldsOf({ items: [itemOf({ confidence: 1.5 })] })).map(
        (f) => f.field,
      ),
    ).toContain('items.0.confidence');
  });

  it('错因标签只认枚举值', async () => {
    expect(
      (await fieldsOf({ items: [itemOf({ causeTags: ['lazy'] })] })).map(
        (f) => f.field,
      ),
    ).toContain('items.0.causeTags');
  });

  it('解析字段完整载荷通过（错误情况 + 解法 + 思维链）', async () => {
    expect(
      await fieldsOf({
        items: [
          itemOf({
            verdict: 'wrong',
            errorAnalysis: '因式分解后只取了正根，漏掉 x+1=0 这一支。',
            solution: '$(x-3)(x+1)=0$，故 $x_1=3,\\ x_2=-1$。',
            thinkingChain: [
              { title: '识别题型', detail: '一元二次方程，优先因式分解。' },
              { title: '分别令因式为 0', detail: '两个因式各给一个根。' },
            ],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it('思维链步骤缺正文 → 路径定位到具体第几步', async () => {
    const fields = await fieldsOf({
      items: [
        itemOf({
          thinkingChain: [
            { title: '第一步', detail: '正文' },
            { title: '第二步', detail: '  ' },
          ],
        }),
      ],
    });

    expect(fields.map((field) => field.field)).toContain(
      'items.0.thinkingChain.1.detail',
    );
  });

  it('思维链超过步数上限被拒绝', async () => {
    const fields = await fieldsOf({
      items: [
        itemOf({
          thinkingChain: Array.from({ length: 21 }, (_, index) => ({
            title: `第 ${index + 1} 步`,
            detail: '正文',
          })),
        }),
      ],
    });

    expect(fields.map((field) => field.field)).toContain(
      'items.0.thinkingChain',
    );
  });

  it('解析来源只认枚举值', async () => {
    expect(
      (await fieldsOf({ items: [itemOf({ solutionSource: 'ai' })] })).map(
        (f) => f.field,
      ),
    ).toContain('items.0.solutionSource');
  });

  it('错误情况超长被拦下（它只该写"错在哪"，不是第二份解法）', async () => {
    expect(
      (
        await fieldsOf({
          items: [itemOf({ errorAnalysis: '错'.repeat(2001) })],
        })
      ).map((f) => f.field),
    ).toContain('items.0.errorAnalysis');
  });

  it('选项必须是对象数组（字符串会被逐项报错，路径定位到第几个选项）', async () => {
    const fields = await fieldsOf({
      items: [itemOf({ options: ['A', 'B'] })],
    });

    expect(fields).not.toHaveLength(0);
    expect(
      fields.every((field) => field.field.startsWith('items.0.options')),
    ).toBe(true);
  });

  it('选项的 key 不能为空', async () => {
    const fields = await fieldsOf({
      items: [itemOf({ options: [{ key: ' ', text: '1' }] })],
    });

    expect(fields.map((field) => field.field)).toContain(
      'items.0.options.0.key',
    );
  });

  it('空列表拒绝（一次提交至少要有一道题）', async () => {
    expect((await fieldsOf({ items: [] })).map((f) => f.field)).toEqual([
      'items',
    ]);
  });

  it('超过批量上限拒绝', async () => {
    const fields = await fieldsOf({
      items: Array.from({ length: QUESTION_BATCH_MAX + 1 }, (_unused, index) =>
        itemOf({ seq: index + 1 }),
      ),
    });

    expect(fields.map((field) => field.field)).toContain('items');
  });

  it('字符串 "false" 转成 false，不会被 Boolean() 悄悄改成 true', async () => {
    const dto = plainToInstance(QuestionBatchDto, {
      items: [itemOf({ complete: 'false' })],
    });

    expect(dto.items[0].complete).toBe(false);
    expect(await validate(dto, { whitelist: true })).toEqual([]);
  });

  it('不认识的字段被白名单剥掉（与全局 ValidationPipe 行为一致）', async () => {
    const dto = plainToInstance(QuestionBatchDto, {
      items: [itemOf({ studentId: 2 })],
    });
    await validate(dto, { whitelist: true });

    // 注：学生身份只来自 API Key，请求体里没有这个参数可传
    expect(dto.items[0]).not.toHaveProperty('studentId');
  });
});

/**
 * 校验一份修正提交
 *
 * @param body 原始请求体
 * @returns 逐字段原因
 */
async function updateFieldsOf(body: unknown) {
  const dto = plainToInstance(WrongQuestionUpdateDto, body);
  return validationFieldsOf(await validate(dto, { whitelist: true }));
}

describe('WrongQuestionUpdateDto', () => {
  it('空载荷通过（全部字段可选，PATCH 语义）', async () => {
    expect(await updateFieldsOf({})).toEqual([]);
  });

  it('内容字段合法时通过', async () => {
    expect(
      await updateFieldsOf({
        type: 'choice',
        stem: '修正后的题干',
        options: [{ key: 'A', text: '1/2' }],
        answer: 'A',
        verdict: 'wrong',
        nodeIds: ['kp-1'],
        causeTags: ['calc'],
        difficulty: 4,
        confidence: 0.7,
      }),
    ).toEqual([]);
  });

  it('题干全空白被拦下（与切题入库同一规则）', async () => {
    expect(
      (await updateFieldsOf({ stem: '   ' })).map((item) => item.field),
    ).toEqual(['stem']);
  });

  it('难度越界报错', async () => {
    expect(
      (await updateFieldsOf({ difficulty: 6 })).map((item) => item.field),
    ).toEqual(['difficulty']);
  });

  it('选项的嵌套错误能定位到下标', async () => {
    expect(
      (await updateFieldsOf({ options: [{ key: '', text: 'x' }] })).map(
        (item) => item.field,
      ),
    ).toEqual(['options.0.key']);
  });

  it('归属与状态字段不在可改范围（传了也被剥掉）', async () => {
    const dto = plainToInstance(WrongQuestionUpdateDto, {
      stem: '新题干',
      studentId: 2,
      imageId: 9,
      seq: 5,
      status: 'confirmed',
      complete: false,
    });
    await validate(dto, { whitelist: true });

    // 注：改归属等于换一道题；状态有专门的动作（confirm / discard）；
    // complete=false 的题压根不入库，所以也不开放
    for (const key of ['studentId', 'imageId', 'seq', 'status', 'complete']) {
      expect(dto).not.toHaveProperty(key);
    }
  });
});

describe('WrongQuestionDiscardDto', () => {
  it('原因必填（丢弃是决定，必须留得下理由）', async () => {
    const dto = plainToInstance(WrongQuestionDiscardDto, {});
    const fields = validationFieldsOf(await validate(dto, { whitelist: true }));

    // 注：一个字段可能违反多条规则（必填 + 格式），逐条上报时 field 会重复，故按集合断言
    expect(new Set(fields.map((item) => item.field))).toEqual(
      new Set(['reason']),
    );
  });

  it('纯空白的原因等于没填', async () => {
    const dto = plainToInstance(WrongQuestionDiscardDto, { reason: '   ' });
    const fields = validationFieldsOf(await validate(dto, { whitelist: true }));

    // 注：一个字段可能违反多条规则（必填 + 格式），逐条上报时 field 会重复，故按集合断言
    expect(new Set(fields.map((item) => item.field))).toEqual(
      new Set(['reason']),
    );
  });

  it('超过 200 字报错', async () => {
    const dto = plainToInstance(WrongQuestionDiscardDto, {
      reason: '字'.repeat(201),
    });
    const fields = validationFieldsOf(await validate(dto, { whitelist: true }));

    // 注：一个字段可能违反多条规则（必填 + 格式），逐条上报时 field 会重复，故按集合断言
    expect(new Set(fields.map((item) => item.field))).toEqual(
      new Set(['reason']),
    );
  });

  it('正常原因通过', async () => {
    const dto = plainToInstance(WrongQuestionDiscardDto, {
      reason: '  这一页重复上传了  ',
    });

    expect(await validate(dto, { whitelist: true })).toEqual([]);
    expect(dto.reason).toBe('这一页重复上传了');
  });
});
