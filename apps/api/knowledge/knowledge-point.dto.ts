// 外部依赖
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * 知识点编码的允许形态
 *
 * 注：编码会出现在 URL、`node_ids` 与 agent 的提示词里，只允许小写字母、数字与连字符，
 * 长度 ≤ 64（与 `QuestionItemDto.nodeIds` 的单个 ID 上限一致）。
 * 中文名字放 `name`，编码用拼音或英文 —— 编码是要被机器长期引用的，改一次就会让
 * 历史题目的 `node_ids` 悬空。
 */
export const KNOWLEDGE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** 知识点编码最大长度 */
export const KNOWLEDGE_ID_MAX = 64;

/** 文本两端去空白 */
function trimText({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** 编码归一化：去空白并转小写（用户手输大写不该被拒，更不该留下两套大小写不同的编码） */
function normalizeId({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

/** 字符串数组逐项去空白并丢弃空项 */
function trimList({ value }: TransformFnParams): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : item))
    .filter((item) => item !== '');
}

/** 布尔字段的宽松转换，注：口径同 `wrong-question.dto.ts` 的 `toBoolean` */
function toBoolean({ value }: TransformFnParams): unknown {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return value;
}

/** 数值字段的宽松转换 */
function toNumber({ value }: TransformFnParams): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return typeof value === 'number' ? value : Number(value);
}

/**
 * 知识点列表查询DTO
 *
 * 注：全局 `ValidationPipe` 开了 `whitelist`，未加装饰器的字段会被剥掉，
 * 所以每个可传字段都必须在这里出现。
 */
export class KnowledgePointQueryDto {
  /** 页码，从 1 开始 */
  @IsInt({ message: '页码必须是整数' })
  @Min(1, { message: '页码最小为 1' })
  @IsOptional()
  @Type(() => Number)
  pi?: number;

  /** 每页条数，默认 20，上限由服务层夹到 100 */
  @IsInt({ message: '每页条数必须是整数' })
  @Min(1, { message: '每页条数最小为 1' })
  @IsOptional()
  @Type(() => Number)
  ps?: number;

  /** 学科（精确匹配） */
  @IsString({ message: '学科必须是文本' })
  @MaxLength(50, { message: '学科不能超过 50 字' })
  @IsOptional()
  @Transform(trimText)
  subject?: string;

  /** 名称关键字（不区分大小写的模糊匹配） */
  @IsString({ message: '关键字必须是文本' })
  @MaxLength(50, { message: '关键字不能超过 50 字' })
  @IsOptional()
  @Transform(trimText)
  keyword?: string;

  /**
   * 启用状态
   *
   * 注：不传表示"不限"。录题时只要启用的（不会把停用的知识点推给 agent），
   * 维护页则三种都要看得到。
   */
  @IsBoolean({ message: '启用状态必须是真/假' })
  @IsOptional()
  @Transform(toBoolean)
  status?: boolean;
}

/**
 * 新建知识点
 *
 * ⚠️ `id` 建完就**不可改**：题目里的 `node_ids` 存的就是它，
 * 改一次等于让历史题目指向一个不存在的知识点。要换编码只能新建 + 停用旧的。
 */
export class KnowledgePointCreateDto {
  /** 知识点编码（slug） */
  @Transform(normalizeId)
  @IsString({ message: '知识点编码必须是文本' })
  @Matches(KNOWLEDGE_ID_PATTERN, {
    message: '知识点编码只能用小写字母、数字与连字符（如 math-g8-linear）',
  })
  @MaxLength(KNOWLEDGE_ID_MAX, {
    message: `知识点编码不能超过 ${KNOWLEDGE_ID_MAX} 个字符`,
  })
  id!: string;

  /** 显示名 */
  @Transform(trimText)
  @IsString({ message: '名称必须是文本' })
  @MinLength(1, { message: '名称不能为空' })
  @MaxLength(50, { message: '名称不能超过 50 字' })
  name!: string;

  /** 学科 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '学科必须是文本' })
  @MaxLength(50, { message: '学科不能超过 50 字' })
  subject?: string;

  /** 年级 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '年级必须是文本' })
  @MaxLength(50, { message: '年级不能超过 50 字' })
  grade?: string;

  /** 别名（页眉印刷标题、常见简称） */
  @IsOptional()
  @Transform(trimList)
  @IsArray({ message: '别名必须是数组' })
  @ArrayMaxSize(20, { message: '别名不能超过 20 个' })
  @IsString({ each: true, message: '别名必须是文本' })
  @MaxLength(100, { each: true, message: '单个别名不能超过 100 字' })
  aliases?: string[];

  /** 排序，注：越小越靠前 */
  @IsOptional()
  @Transform(toNumber)
  @IsInt({ message: '排序必须是整数' })
  @Min(0, { message: '排序不能为负' })
  sort?: number;
}

/**
 * 修改知识点
 *
 * 注：不含 `id`（改编码会让历史题目悬空）。下线用 `status = false`，不删行。
 */
export class KnowledgePointUpdateDto {
  /** 显示名 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '名称必须是文本' })
  @MinLength(1, { message: '名称不能为空' })
  @MaxLength(50, { message: '名称不能超过 50 字' })
  name?: string;

  /** 学科 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '学科必须是文本' })
  @MaxLength(50, { message: '学科不能超过 50 字' })
  subject?: string;

  /** 年级 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '年级必须是文本' })
  @MaxLength(50, { message: '年级不能超过 50 字' })
  grade?: string;

  /** 别名 */
  @IsOptional()
  @Transform(trimList)
  @IsArray({ message: '别名必须是数组' })
  @ArrayMaxSize(20, { message: '别名不能超过 20 个' })
  @IsString({ each: true, message: '别名必须是文本' })
  @MaxLength(100, { each: true, message: '单个别名不能超过 100 字' })
  aliases?: string[];

  /** 排序 */
  @IsOptional()
  @Transform(toNumber)
  @IsInt({ message: '排序必须是整数' })
  @Min(0, { message: '排序不能为负' })
  sort?: number;

  /** 启用状态 */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '启用状态必须是真/假' })
  status?: boolean;
}
