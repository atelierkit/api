// 外部依赖
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * 表单里的数字文本 → number
 *
 * ⚠️ `multipart/form-data` 的文本字段到 `@Body()` 里全是**字符串**（`"2"`），
 * 而 `@IsInt()` 只认 number；全局管道刻意不开 `enableImplicitConversion`
 * （它会把 `"false"` 变成 `true`），所以每个数值字段都要自己转一次。
 * 空串当作「未填」，避免 `Number('') === 0` 去撞 `@Min(1)`
 *
 * @param params class-transformer 的转换参数
 * @returns 数字或 undefined
 */
function toNumberOrUndefined({ value }: TransformFnParams): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return typeof value === 'number' ? value : Number(value);
}

/** 上传采集图片（multipart 的文本字段，文件本身走 `file`） */
export class CaptureCreateDto {
  /**
   * 所属学生ID
   *
   * 注：**可选，只做一致性校验** —— 身份一律来自 API Key。传了就必须与 Key 绑定的
   * 学生一致（不一致 403），防止「学生的 Key 配了别人的 ID」
   */
  @IsOptional()
  @Transform(toNumberOrUndefined)
  @IsInt({ message: '学生ID必须是整数' })
  @Min(1, { message: '学生ID不合法' })
  studentId?: number;

  /**
   * 学生提交时那句补充说明的原话
   *
   * 注：这是错因的唯一来源（图片里只有对错，没有"为什么错"），存原话不提炼
   */
  @IsOptional()
  @IsString({ message: '补充说明必须是文本' })
  @MaxLength(500, { message: '补充说明不能超过 500 字' })
  note?: string;
}
