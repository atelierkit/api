// 外部依赖
import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
// 内部依赖
import {
  Allow,
  ApiKeyCreateDto,
  ApiKeyService,
  ReqId,
  ROLE_ADMIN,
  UserId,
} from '@shared';
import { StudentService } from './student.service.js';

/**
 * 学生 API Key 的签发与管理（浏览器通道，仅管理员）
 *
 * 为什么单独一个控制器而不是塞进 `StudentController`：
 * 1. 这三条路由是**凭据管理**，权限比学生档案更窄（档案家长可看，Key 只有管理员能碰）；
 * 2. 类级 `@Allow(ROLE_ADMIN)` 写在独立控制器上，不会顺手把档案接口也收窄成管理员。
 *
 * 注：明文 Key **只在签发响应里出现一次**，列表接口永不回显，也不写日志。
 */
@Controller('student')
@Allow(ROLE_ADMIN)
export class StudentKeyController {
  /**
   * 构造函数
   *
   * @param apiKeySrv Key 服务
   * @param studentSrv 学生服务，注：只用来校验学生存在
   */
  constructor(
    private readonly apiKeySrv: ApiKeyService,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 签发一把 Key
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param values 签发参数
   * @param reqId 请求ID
   * @returns 含明文 Key 的视图
   */
  @Post(':id/keys')
  async issue(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() values: ApiKeyCreateDto,
    @ReqId() reqId: number,
  ) {
    await this.assertStudent(id);
    return this.apiKeySrv.issue(id, values, userId, reqId);
  }

  /**
   * 某学生的 Key 列表
   *
   * @param id 学生ID
   * @returns Key 视图列表
   */
  @Get(':id/keys')
  async list(@Param('id', ParseIntPipe) id: number) {
    await this.assertStudent(id);
    return this.apiKeySrv.list(id);
  }

  /**
   * 撤销一把 Key
   *
   * @param userId 当前用户ID
   * @param id 学生ID
   * @param keyId Key ID
   * @param reqId 请求ID
   * @returns 是否成功
   */
  @Delete(':id/keys/:keyId')
  revoke(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('keyId', ParseIntPipe) keyId: number,
    @ReqId() reqId: number,
  ) {
    return this.apiKeySrv.revoke(id, keyId, userId, reqId);
  }

  /**
   * 断言学生存在
   *
   * 注：管理员签 Key 时没有"可见范围"要算（本来就是全量），
   * 但"给不存在的学生签 Key"必须当场 404，否则会在库里留一条孤儿 Key
   *
   * @param id 学生ID
   * @throws NotFoundException 学生不存在时抛出
   */
  private async assertStudent(id: number): Promise<void> {
    const student = await this.studentSrv.showById(id);
    if (!student) {
      throw new NotFoundException('学生不存在');
    }
  }
}
