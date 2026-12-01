// 外部依赖
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** 最近复习窗口的默认天数 */
export const STATS_DAYS_DEFAULT = 7;
/** 最近复习窗口的最小天数 */
export const STATS_DAYS_MIN = 1;
/** 最近复习窗口的最大天数 */
export const STATS_DAYS_MAX = 90;

/**
 * 总览查询
 *
 * 注：`studentId` 不传按可见范围汇总；显式传了不可见的学生按 404 处理（与复习队列同口径）。
 */
export class StatsOverviewQueryDto {
  /** 学生ID */
  @IsInt({ message: '学生ID必须是整数' })
  @IsOptional()
  @Type(() => Number)
  studentId?: number;

  /** 最近复习窗口（天），默认 7 */
  @IsInt({ message: '天数必须是整数' })
  @Min(STATS_DAYS_MIN, { message: `天数最小为 ${STATS_DAYS_MIN}` })
  @Max(STATS_DAYS_MAX, { message: `天数最大为 ${STATS_DAYS_MAX}` })
  @IsOptional()
  @Type(() => Number)
  days?: number;
}

/** 知识点分布查询 */
export class StatsKnowledgeQueryDto {
  /** 学生ID */
  @IsInt({ message: '学生ID必须是整数' })
  @IsOptional()
  @Type(() => Number)
  studentId?: number;
}
