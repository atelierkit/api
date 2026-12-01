// 外部依赖
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/**
 * 复习队列查询
 *
 * 注 1：`studentId` 不传时按当前账号的可见范围取 ——
 * 学生只会取到自己、家长取到名下全部、管理员取到全部。
 * 注 2：`limit` 不在这里设上限，越界值由服务层夹到 50（与列表的 `ps` 同口径：
 * 返回 400 只会让前端的每页选择器变成可用性问题）。
 */
export class ReviewQueueQueryDto {
  /** 学生ID，注：不在当前账号可见范围内时按 404 处理 */
  @IsInt({ message: '学生ID必须是整数' })
  @IsOptional()
  @Type(() => Number)
  studentId?: number;

  /** 本次取题上限，默认 20、最多 50 */
  @IsInt({ message: '取题上限必须是整数' })
  @Min(1, { message: '取题上限最小为 1' })
  @IsOptional()
  @Type(() => Number)
  limit?: number;
}

/**
 * 复习概览查询
 *
 * 注：`studentId` 与队列同口径 —— 不传按可见范围汇总，传了不可见的学生返回 404。
 */
export class ReviewSummaryQueryDto {
  /** 学生ID */
  @IsInt({ message: '学生ID必须是整数' })
  @IsOptional()
  @Type(() => Number)
  studentId?: number;
}
