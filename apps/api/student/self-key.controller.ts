// 外部依赖
import {
  Body,
  Controller,
  Delete,
  Get,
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
  ROLE_STUDENT,
  UserId,
  captureConfigOf,
} from '@shared';
import { StudentService } from './student.service.js';

/**
 * 学生自助申请 API Key（浏览器通道，仅学生本人）
 *
 * 三条边界：
 * 1. **走登录态，不走 Key 通道** —— 用 Key 签发 Key 是逻辑闭环，必然不可行；
 * 2. **只能给自己签** —— 路由上没有 `studentId` 可传，身份由 `userId` 反查
 *    `teach_students.account_user_id`（`StudentService.ownStudentIdOf`）；
 * 3. 挂在 `/me` 而不是 `/student/me` —— 后者会被管理员通道的 `/student/:id/keys`
 *    先匹配到，`me` 送进 `ParseIntPipe` 直接变成 400。换前缀比依赖控制器注册顺序稳。
 *
 * 注：明文 Key 只在签发响应里出现一次，且附带可直接落盘的 `capture.env` 内容；
 * 列表接口永不回显明文。
 */
@Controller('me')
@Allow(ROLE_STUDENT)
export class SelfKeyController {
  /**
   * 构造函数
   *
   * @param apiKeySrv Key 服务
   * @param studentSrv 学生服务，注：只用来把登录账号映射到自己的档案
   */
  constructor(
    private readonly apiKeySrv: ApiKeyService,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 为自己签发一把 Key
   *
   * 响应里多一个 `config` 字段：桌面端把它的内容存成 `capture.env` 即可，
   * 学生不需要手抄 Key，更不需要把它贴进对话。
   *
   * @param userId 当前账号ID
   * @param values 签发参数，注：只用 `name`
   * @param reqId 请求ID
   * @returns 含明文 Key 与凭据文件内容的视图
   */
  @Post('keys')
  async issue(
    @UserId() userId: number,
    @Body() values: ApiKeyCreateDto,
    @ReqId() reqId: number,
  ) {
    /** 自己的档案ID */
    const studentId = await this.studentSrv.ownStudentIdOf(userId);
    /** 签发结果 */
    const issued = await this.apiKeySrv.issueSelf(
      studentId,
      values,
      userId,
      reqId,
    );
    /** 对外地址，注：取服务端配置，不由前端拼 */
    const apiBase = (process.env.PUBLIC_API_BASE ?? '').trim();
    return { ...issued, config: captureConfigOf(issued.key, apiBase) };
  }

  /**
   * 自己的 Key 列表
   *
   * @param userId 当前账号ID
   * @returns Key 视图列表（不含明文）
   */
  @Get('keys')
  async list(@UserId() userId: number) {
    /** 自己的档案ID */
    const studentId = await this.studentSrv.ownStudentIdOf(userId);
    return this.apiKeySrv.list(studentId);
  }

  /**
   * 撤销自己的一把 Key
   *
   * @param userId 当前账号ID
   * @param keyId Key ID
   * @param reqId 请求ID
   * @returns 是否成功
   */
  @Delete('keys/:keyId')
  async revoke(
    @UserId() userId: number,
    @Param('keyId', ParseIntPipe) keyId: number,
    @ReqId() reqId: number,
  ) {
    /** 自己的档案ID */
    const studentId = await this.studentSrv.ownStudentIdOf(userId);
    return this.apiKeySrv.revoke(studentId, keyId, userId, reqId);
  }
}
