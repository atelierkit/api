// 外部依赖
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** 签发学生 API Key */
export class ApiKeyCreateDto {
  /** 名称，注：便于区分设备（如「戚泽然的手机」），不参与鉴权 */
  @IsOptional()
  @IsString({ message: '名称必须是文本' })
  @MaxLength(50, { message: '名称不能超过 50 字' })
  name?: string;

  /** 过期时间（毫秒时间戳），缺省 0 表示永不过期 */
  @IsOptional()
  @IsInt({ message: '过期时间必须是整数时间戳' })
  @Min(0, { message: '过期时间不合法' })
  expiresAt?: number;
}
