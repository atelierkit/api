// 外部依赖
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
// 内部依赖
import {
  CAUSE_TAGS,
  ERROR_ANALYSIS_MAX,
  QUESTION_BATCH_MAX,
  QUESTION_TYPES,
  SOLUTION_MAX,
  SOLUTION_SOURCES,
  THINKING_CHAIN_MAX_STEPS,
  THINKING_STEP_DETAIL_MAX,
  THINKING_STEP_TITLE_MAX,
  VERDICTS,
  type CauseTag,
  type QuestionType,
  type SolutionSource,
  type Verdict,
} from './wrong-question.constant.js';

/**
 * 文本两端去空白
 *
 * 注：agent 给的题干常带换行与缩进，原样入库会让"看起来一样的两道题"不相等，
 * 也会让 `MinLength(1)` 放过全是空格的题干
 *
 * @param params class-transformer 的转换参数
 * @returns 去空白后的文本，非字符串原样返回（交给校验器报错）
 */
function trimText({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * 布尔字段的宽松转换
 *
 * 注：JSON 里正常是 `true` / `false`，但 agent 偶尔会发字符串 `"false"`。
 * 全局管道刻意不开 `enableImplicitConversion`（`Boolean('false') === true`，
 * 会把"没答对"静默改成"答对"），所以这里只认明确的 `"true"` / `"false"`，
 * 其余原样返回交给 `@IsBoolean()` 报错
 *
 * @param params class-transformer 的转换参数
 * @returns 布尔值或原始值
 */
function toBoolean({ value }: TransformFnParams): unknown {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return value;
}

/**
 * 数值字段的宽松转换
 *
 * 注：同上，字符串 `"3"` 转成 `3`，空串当"未填"，其余交给校验器
 *
 * @param params class-transformer 的转换参数
 * @returns 数字或 undefined
 */
function toNumber({ value }: TransformFnParams): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return typeof value === 'number' ? value : Number(value);
}

/** 选择题的一个选项 */
export class QuestionOptionDto {
  /** 选项键，如 A / B */
  @Transform(trimText)
  @IsString({ message: '选项键必须是文本' })
  @MinLength(1, { message: '选项键不能为空' })
  @MaxLength(8, { message: '选项键不能超过 8 个字符' })
  key!: string;

  /** 选项文本 */
  @Transform(trimText)
  @IsString({ message: '选项文本必须是文本' })
  @MaxLength(500, { message: '选项文本不能超过 500 字' })
  text!: string;
}

/**
 * 思维链的一步
 *
 * 注：`title` 与 `detail` 都必填。这里与 `errorAnalysis` 的策略不同 ——
 * 空标题或空正文的"步骤"没有任何信息量，收进来只会在复习页渲染出一行空白；
 * 而整段解析缺失是可以接受的（前端标「解析待补」）。
 */
export class ThinkingStepDto {
  /** 这一步做什么 */
  @Transform(trimText)
  @IsString({ message: '步骤标题必须是文本' })
  @MinLength(1, { message: '步骤标题不能为空' })
  @MaxLength(THINKING_STEP_TITLE_MAX, {
    message: `步骤标题不能超过 ${THINKING_STEP_TITLE_MAX} 字`,
  })
  title!: string;

  /** 这一步怎么做、为什么这么做 */
  @Transform(trimText)
  @IsString({ message: '步骤正文必须是文本' })
  @MinLength(1, { message: '步骤正文不能为空' })
  @MaxLength(THINKING_STEP_DETAIL_MAX, {
    message: `步骤正文不能超过 ${THINKING_STEP_DETAIL_MAX} 字`,
  })
  detail!: string;
}

/**
 * 一道切题结果
 *
 * ⚠️ **没有 `studentId`**：学生身份来自 API Key，一道题不可能被记到别的孩子名下。
 * 这不是靠 agent 记得传，而是靠"没有这个参数可传"。
 */
export class QuestionItemDto {
  /**
   * 该图内的题号，幂等键的一半
   *
   * 注：同一张图重复提交时按 `(image_id, seq)` 覆盖，所以 `seq` 必须由 agent
   * 稳定给出 —— 同一页两次识别给出不同题号，就会变成两份题而不是覆盖
   */
  @Transform(toNumber)
  @IsInt({ message: '题号必须是整数' })
  @Min(1, { message: '题号从 1 开始' })
  @Max(999, { message: '题号不能超过 999' })
  seq!: number;

  /** 题型（fill / choice / solve / judge） */
  @IsIn(QUESTION_TYPES, { message: '题型只能是 fill / choice / solve / judge' })
  type!: QuestionType;

  /** 题干纯文本 */
  @Transform(trimText)
  @IsString({ message: '题干必须是文本' })
  @MinLength(1, { message: '题干不能为空' })
  @MaxLength(4000, { message: '题干不能超过 4000 字' })
  stem!: string;

  /** 题干 LaTeX，注：与 `stem` 并存不替代，渲染失败时可降级成纯文本 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '题干公式必须是文本' })
  @MaxLength(8000, { message: '题干公式不能超过 8000 字符' })
  stemLatex?: string;

  /** 选择题选项 */
  @IsOptional()
  @IsArray({ message: '选项必须是数组' })
  @ArrayMaxSize(8, { message: '选项不能超过 8 个' })
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];

  /** 正确答案 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '答案必须是文本' })
  @MaxLength(4000, { message: '答案不能超过 4000 字' })
  answer?: string;

  /** 学生作答（原文，不做对错判断） */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '学生作答必须是文本' })
  @MaxLength(4000, { message: '学生作答不能超过 4000 字' })
  studentAnswer?: string;

  /**
   * 作答被划掉
   *
   * 注：实测样本第 1、3 题的作答都被红笔划掉。不单独记这一位，会把**已作废的答案**
   * 当成学生的作答；它同时是"学生自己发现答错"的信号（设计 §12.2 ③）
   */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '作答划掉标记必须是真/假' })
  answerStruck?: boolean;

  /**
   * 题干是否完整
   *
   * ⚠️ **必填且逐题判断**：整张图看上去完整，单题也可能被裁掉下半部分（实测 4(2)、8(3)）。
   * `false` 的题**不入库**，进「待重拍」—— 复习时看不懂残缺题干
   */
  @Transform(toBoolean)
  @IsBoolean({ message: '题干完整标记必须是真/假，且必填' })
  complete!: boolean;

  /** 判定（right / wrong / unknown），注：来自红笔痕迹或学生说明 */
  @IsOptional()
  @IsIn(VERDICTS, { message: '判定只能是 right / wrong / unknown' })
  verdict?: Verdict;

  /** 知识点ID，注：优先取自页眉印刷标题（设计 §12.2 ①），匹配不到留空 = 未归类 */
  @IsOptional()
  @IsArray({ message: '知识点必须是数组' })
  @ArrayMaxSize(12, { message: '知识点不能超过 12 个' })
  @IsString({ each: true, message: '知识点ID必须是文本' })
  @MaxLength(64, { each: true, message: '知识点ID不能超过 64 个字符' })
  nodeIds?: string[];

  /** 错因标签，注：主要来自学生提交时那句补充说明 */
  @IsOptional()
  @IsArray({ message: '错因标签必须是数组' })
  @ArrayMaxSize(CAUSE_TAGS.length, { message: '错因标签数量超出范围' })
  @IsIn(CAUSE_TAGS, { each: true, message: '错因标签不在取值范围内' })
  causeTags?: CauseTag[];

  /** 难度 1–5 */
  @IsOptional()
  @Transform(toNumber)
  @IsInt({ message: '难度必须是整数' })
  @Min(1, { message: '难度取 1–5' })
  @Max(5, { message: '难度取 1–5' })
  difficulty?: number;

  /** 识别置信度 0–1，注：低于阈值前端标黄提示复核 */
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({}, { message: '置信度必须是数字' })
  @Min(0, { message: '置信度取 0–1' })
  @Max(1, { message: '置信度取 0–1' })
  confidence?: number;

  /**
   * 错误情况
   *
   * 注：**故意不定为必填**。图片看不清作答过程时，硬性必填只会让 agent 编一段；
   * 留空后在列表标「解析待补」，由人工补，比编造安全。
   */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '错误情况必须是文本' })
  @MaxLength(ERROR_ANALYSIS_MAX, {
    message: `错误情况不能超过 ${ERROR_ANALYSIS_MAX} 字`,
  })
  errorAnalysis?: string;

  /** 正确解法（Markdown + LaTeX） */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '正确解法必须是文本' })
  @MaxLength(SOLUTION_MAX, {
    message: `正确解法不能超过 ${SOLUTION_MAX} 字`,
  })
  solution?: string;

  /**
   * 解题思维链
   *
   * 注：`@ValidateNested({ each: true })` 与 `@Type()` 缺一不可 —— 只写前者，
   * 数组元素会被当成普通对象放过；只写后者，错误不会被上报。
   */
  @IsOptional()
  @IsArray({ message: '思维链必须是数组' })
  @ArrayMaxSize(THINKING_CHAIN_MAX_STEPS, {
    message: `思维链不能超过 ${THINKING_CHAIN_MAX_STEPS} 步`,
  })
  @ValidateNested({ each: true })
  @Type(() => ThinkingStepDto)
  thinkingChain?: ThinkingStepDto[];

  /** 解析来源，注：agent 不应主动传其它值；留给人工修订通道使用 */
  @IsOptional()
  @IsIn(SOLUTION_SOURCES, {
    message: '解析来源只能是 agent / parent / teacher',
  })
  solutionSource?: SolutionSource;
}

/** 批量提交切题结果 */
export class QuestionBatchDto {
  /**
   * 切题结果
   *
   * 注：`@ValidateNested({ each: true })` + `@Type()` 缺一不可 —— 只写前者，
   * `items` 会被当成普通对象放过；只写后者，错误不会被上报。
   * 嵌套错误的路径由全局 `exceptionFactory` 拼成 `items.0.stem`
   */
  @IsArray({ message: '题目列表必须是数组' })
  @ArrayNotEmpty({ message: '请至少提交一道题' })
  @ArrayMaxSize(QUESTION_BATCH_MAX, {
    message: `一次最多提交 ${QUESTION_BATCH_MAX} 道题`,
  })
  @ValidateNested({ each: true })
  @Type(() => QuestionItemDto)
  items!: QuestionItemDto[];

  /**
   * 是否允许服务端按置信度自动确认
   *
   * 注 1：默认 `true` —— 录入即复习，逐条人工确认会让家长在第 3 题放弃。
   * 注 2：只影响**本次新建**的行。重复提交覆盖既有题时保留原状态，
   * 否则重识别会把已掌握的题打回待复习（见 `QuestionUpdate` 的注释）。
   * 注 3：传 `false` 时全部落 `draft`，供"我想先看看再入库"的场景。
   */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '自动确认标记必须是真/假' })
  autoConfirm?: boolean;
}

/**
 * 修正错题字段（浏览器通道，仅草稿可用）
 *
 * 只开放**内容字段**：`studentId` / `imageId` / `seq` / `status` / 掌握度都不在这里 ——
 * 归属与来源改了就等于换了一道题，状态与掌握度有各自的动作（confirm / discard / 复习）。
 *
 * 注：不含 `complete`。`complete:false` 的题**不入库**（提交时就被跳过、进"待重拍"），
 * 所以库里的题恒为完整；把它开放成可改的，只会造出"库里有残缺题、却仍然能被确认"的状态。
 */
export class WrongQuestionUpdateDto {
  /** 题型 */
  @IsOptional()
  @IsIn(QUESTION_TYPES, { message: '题型只能是 fill / choice / solve / judge' })
  type?: QuestionType;

  /** 题干纯文本 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '题干必须是文本' })
  @MinLength(1, { message: '题干不能为空' })
  @MaxLength(4000, { message: '题干不能超过 4000 字' })
  stem?: string;

  /** 题干 LaTeX */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '题干公式必须是文本' })
  @MaxLength(8000, { message: '题干公式不能超过 8000 字符' })
  stemLatex?: string;

  /** 选择题选项，注：传空数组表示清空 */
  @IsOptional()
  @IsArray({ message: '选项必须是数组' })
  @ArrayMaxSize(8, { message: '选项不能超过 8 个' })
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];

  /** 正确答案 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '答案必须是文本' })
  @MaxLength(4000, { message: '答案不能超过 4000 字' })
  answer?: string;

  /** 学生作答原文 */
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: '学生作答必须是文本' })
  @MaxLength(4000, { message: '学生作答不能超过 4000 字' })
  studentAnswer?: string;

  /** 作答是否被划掉（划掉的不能当作有效答案） */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '作答划掉标记必须是真/假' })
  answerStruck?: boolean;

  /** 判定 */
  @IsOptional()
  @IsIn(VERDICTS, { message: '判定只能是 right / wrong / unknown' })
  verdict?: Verdict;

  /** 知识点ID，注：传空数组表示清空归类 */
  @IsOptional()
  @IsArray({ message: '知识点必须是数组' })
  @ArrayMaxSize(12, { message: '知识点不能超过 12 个' })
  @IsString({ each: true, message: '知识点ID必须是文本' })
  @MaxLength(64, { each: true, message: '知识点ID不能超过 64 个字符' })
  nodeIds?: string[];

  /** 错因标签，注：传空数组表示清空 */
  @IsOptional()
  @IsArray({ message: '错因标签必须是数组' })
  @ArrayMaxSize(CAUSE_TAGS.length, { message: '错因标签数量超出范围' })
  @IsIn(CAUSE_TAGS, { each: true, message: '错因标签不在取值范围内' })
  causeTags?: CauseTag[];

  /** 难度 1–5 */
  @IsOptional()
  @Transform(toNumber)
  @IsInt({ message: '难度必须是整数' })
  @Min(1, { message: '难度取 1–5' })
  @Max(5, { message: '难度取 1–5' })
  difficulty?: number;

  /** 识别置信度 0–1 */
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({}, { message: '置信度必须是数字' })
  @Min(0, { message: '置信度取 0–1' })
  @Max(1, { message: '置信度取 0–1' })
  confidence?: number;
}

/**
 * 丢弃错题
 *
 * 注：原因**必填**。丢弃是"以后不再复习这道题"的决定，没有理由的记录
 * 三个月后没人能解释它为什么不见了；原因写进 `operates.remark`
 * （变更追溯本来就落在那里，不为一次性文本新增列）。
 */
export class WrongQuestionDiscardDto {
  /** 丢弃原因 */
  @Transform(trimText)
  @IsString({ message: '丢弃原因必须是文本' })
  @MinLength(1, { message: '请填写丢弃原因' })
  @MaxLength(200, { message: '丢弃原因不能超过 200 字' })
  reason!: string;
}
