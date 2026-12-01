// 外部依赖
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
// 内部依赖
import { REVIEW_GRADES, type ReviewGrade } from './review.constant.js';

/** 提交一次复习结果 */
export class ReviewResultDto {
  /** 评分：again / hard / good */
  @IsIn(REVIEW_GRADES, { message: '复习评分取值不正确' })
  grade!: ReviewGrade;

  /**
   * 客户端看到的复习次数（并发守卫）
   *
   * 注：必须回传 —— 两张设备同时打开复习页时，后提交的那次如果盲目累加，
   * 会把前一次的间隔覆盖掉（复习次数翻倍、间隔停留在旧值）。
   */
  @IsInt({ message: '复习次数必须是整数' })
  @Min(0, { message: '复习次数不能为负数' })
  @Type(() => Number)
  reviewCount!: number;
}

/** 撤销掌握 */
export class ReviewUnmasterDto {
  /** 撤销原因，注：可不填；填了就落进操作日志的备注，便于回看“为什么又放回复习” */
  @IsString({ message: '撤销原因必须是文本' })
  @MaxLength(200, { message: '撤销原因不能超过 200 字' })
  @IsOptional()
  note?: string;
}
