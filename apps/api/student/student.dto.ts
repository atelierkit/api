// 外部依赖
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
// 内部依赖
import {
  RELATION_PARENT,
  RELATION_TEACHER,
} from './student-relation.entity.js';

/** 创建学生档案 */
export class StudentCreateDto {
  /** 姓名 */
  @IsString({ message: '姓名必须是文本' })
  @IsNotEmpty({ message: '姓名不能为空' })
  @MaxLength(50, { message: '姓名不能超过 50 字' })
  name!: string;

  /** 年级，注：自由文本，不参与权限判断 */
  @IsOptional()
  @IsString({ message: '年级必须是文本' })
  @MaxLength(50, { message: '年级不能超过 50 字' })
  grade?: string;
}

/** 修改学生档案 */
export class StudentUpdateDto {
  /** 姓名 */
  @IsOptional()
  @IsString({ message: '姓名必须是文本' })
  @IsNotEmpty({ message: '姓名不能为空' })
  @MaxLength(50, { message: '姓名不能超过 50 字' })
  name?: string;

  /** 年级 */
  @IsOptional()
  @IsString({ message: '年级必须是文本' })
  @MaxLength(50, { message: '年级不能超过 50 字' })
  grade?: string;
}

/** 关联账号到学生 */
export class StudentRelationCreateDto {
  /** 目标账号ID（家长） */
  @IsInt({ message: '账号ID必须是整数' })
  @Min(1, { message: '账号ID不合法' })
  userId!: number;

  /** 关系类型，缺省为家长 */
  @IsOptional()
  @IsIn([RELATION_PARENT, RELATION_TEACHER], { message: '关系类型不合法' })
  relation?: string;
}

/** 绑定登录账号到学生档案 */
export class StudentAccountDto {
  /** 目标账号ID，注：必须是具备 student 角色的账号 */
  @IsInt({ message: '账号ID必须是整数' })
  @Min(1, { message: '账号ID不合法' })
  userId!: number;
}

/** 学生列表查询 */
export class StudentQueryDto {
  /** 姓名关键字 */
  @IsOptional()
  @IsString({ message: '关键字必须是文本' })
  @MaxLength(50, { message: '关键字不能超过 50 字' })
  keyword?: string;
}
