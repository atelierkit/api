// 外部依赖
import { describe, expect, it } from 'vitest';
import type { ValidationError } from 'class-validator';
// 内部依赖
import {
  VALIDATION_FAILED,
  ValidationFailedException,
  validationFieldsOf,
} from './validation.exception.js';
import type { ValidationFailedBody } from './validation.exception.js';

describe('校验失败异常', () => {
  it('响应体是逐字段形状，不是 Nest 默认的 statusCode/error', () => {
    /** 响应体 */
    const body = new ValidationFailedException([
      { field: 'note', reason: '补充说明不能超过 500 字' },
    ]).getResponse() as ValidationFailedBody;

    expect(body.code).toBe(VALIDATION_FAILED);
    expect(body.message).toBe('提交内容有误，请按提示逐项修正');
    expect(body.fields).toEqual([
      { field: 'note', reason: '补充说明不能超过 500 字' },
    ]);
    expect(body).not.toHaveProperty('statusCode');
  });

  it('HTTP 状态码仍是 400', () => {
    expect(new ValidationFailedException([]).getStatus()).toBe(400);
  });

  it('单字段快捷构造：没给概述时直接用原因，省一句没有信息量的话', () => {
    /** 异常 */
    const error = ValidationFailedException.one('file', '请选择要上传的图片');
    /** 响应体 */
    const body = error.getResponse() as ValidationFailedBody;
    expect(body.message).toBe('请选择要上传的图片');
    expect(body.fields).toEqual([
      { field: 'file', reason: '请选择要上传的图片' },
    ]);
  });
});

describe('把 class-validator 错误摊平', () => {
  it('顶层字段逐条列出（同一字段多条约束各占一行）', () => {
    /** class-validator 的错误 */
    const errors = [
      {
        property: 'name',
        constraints: {
          isNotEmpty: '姓名不能为空',
          maxLength: '姓名不能超过 50 字',
        },
      },
    ] as ValidationError[];

    expect(validationFieldsOf(errors)).toEqual([
      { field: 'name', reason: '姓名不能为空' },
      { field: 'name', reason: '姓名不能超过 50 字' },
    ]);
  });

  it('嵌套 DTO 拼成点号路径 —— 只回 items 等于让人自己猜是哪一项', () => {
    /** 嵌套错误 */
    const errors = [
      {
        property: 'items',
        children: [
          {
            property: '0',
            children: [
              { property: 'stem', constraints: { isNotEmpty: '题干不能为空' } },
            ],
          },
        ],
      },
    ] as unknown as ValidationError[];

    expect(validationFieldsOf(errors)).toEqual([
      { field: 'items.0.stem', reason: '题干不能为空' },
    ]);
  });

  it('没有约束也没有子错误的节点被跳过', () => {
    expect(validationFieldsOf([{ property: 'x' }] as ValidationError[])).toEqual(
      [],
    );
  });
});
