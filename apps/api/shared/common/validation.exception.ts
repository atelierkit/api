// 外部依赖
import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/**
 * 校验失败的业务码
 *
 * 注：agent 依赖它区分「我传错了」与「服务端炸了」—— 只看 HTTP 400 不够，
 * 400 里既有字段校验失败，也有业务规则拒绝
 */
export const VALIDATION_FAILED = 'VALIDATION_FAILED';

/** 逐字段的失败原因 */
export interface ValidationField {
  /** 出错字段，嵌套时用点号连接，如 `items.0.stem` */
  field: string;
  /** 人能读懂的原因，可直接回给学生 */
  reason: string;
}

/** 校验失败的响应体形状，注：与 `AGENTS.md` 的约定一致 */
export interface ValidationFailedBody {
  /** 业务码 */
  code: typeof VALIDATION_FAILED;
  /** 概述 */
  message: string;
  /** 逐字段原因，agent 按它自愈 */
  fields: ValidationField[];
}

/**
 * 校验失败异常
 *
 * 注：响应体是**逐字段**的 `{ code, message, fields }`，而不是 Nest 默认的
 * `{ statusCode, message, error }` —— agent 拿到「第几项、哪个字段、为什么」才知道
 * 该改哪里；只给一句 "Bad Request" 它只能整批重试
 */
export class ValidationFailedException extends BadRequestException {
  /**
   * 构造函数
   *
   * @param fields 逐字段原因
   * @param message 概述
   */
  constructor(
    fields: ValidationField[],
    message: string = '提交内容有误，请按提示逐项修正',
  ) {
    super({ code: VALIDATION_FAILED, message, fields });
  }

  /**
   * 单个字段的快捷构造
   *
   * @param field 字段名
   * @param reason 原因
   * @param message 概述，缺省与原因相同（单字段时多写一句没有信息量）
   * @returns 校验失败异常
   */
  static one(
    field: string,
    reason: string,
    message: string = reason,
  ): ValidationFailedException {
    return new ValidationFailedException([{ field, reason }], message);
  }
}

/**
 * 把 class-validator 的错误摊平成逐字段原因
 *
 * 注：嵌套 DTO（`items[]`）的错误挂在 `children` 上，路径要拼成 `items.0.stem`
 * 才能定位 —— 只回 `items` 等于让人自己猜是哪一项
 *
 * @param errors class-validator 的错误清单
 * @param prefix 路径前缀，注：递归用
 * @returns 逐字段原因
 */
export function validationFieldsOf(
  errors: ValidationError[],
  prefix: string = '',
): ValidationField[] {
  /** 逐字段原因 */
  const fields: ValidationField[] = [];
  for (const error of errors) {
    /** 当前字段路径 */
    const path = `${prefix}${error.property}`;
    for (const reason of Object.values(error.constraints ?? {})) {
      fields.push({ field: path, reason });
    }
    if (error.children?.length) {
      fields.push(...validationFieldsOf(error.children, `${path}.`));
    }
  }
  return fields;
}
