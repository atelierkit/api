// 外部依赖
import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
// 内部依赖
import {
  ApiKeyGuard,
  ApiKeyOnly,
  ApiScopes,
  RequireScope,
  ReqId,
  SCOPE_WQ_WRITE,
  StudentKeyId,
} from '@shared';
import { CAPTURE_MAX_BYTES } from './capture.constant.js';
import { CaptureCreateDto } from './capture.dto.js';
import { CaptureService, UploadedImageFile } from './capture.service.js';
import { StudentService } from '../student/student.service.js';

/**
 * 采集接口（学生端 agent 专用，走 API Key 通道）
 *
 * 类上两个标记缺一不可：
 * - `@ApiKeyOnly()`：让全局 `TokenGuard` 不要求 `token` 头（学生端没有 JWT）；
 * - `@UseGuards(ApiKeyGuard)`：真正校验 Key 并把学生身份挂到请求上。
 * 只写前者 = 裸奔，只写后者 = 请求先被 `TokenGuard` 拦成 401。
 */
@Controller('capture')
@ApiKeyOnly()
@UseGuards(ApiKeyGuard)
export class CaptureController {
  /**
   * 构造函数
   *
   * @param captureSrv 采集服务
   * @param studentSrv 学生服务，注：只用不鉴权的 `showById`，Key 已是身份
   */
  constructor(
    private readonly captureSrv: CaptureService,
    private readonly studentSrv: StudentService,
  ) {}

  /**
   * 上传一张采集图片
   *
   * 注 1：`file` 走 multer 内存存储，校验文件头后才落盘 —— 先落盘再校验会留下脏文件；
   * `limits.fileSize` 超限由 multer 抛 413，业务层的 400 只兜「刚好绕过限制」的情况。
   * 注 2：**重复上传返回 200 + `deduped:true`**，不是 409 —— agent 视其为成功并继续切题，
   * 409 会让它误判失败并重试。
   *
   * @param file 上传的图片（表单字段名固定为 `file`）
   * @param values 表单文本字段（`note`，以及只做一致性校验的 `studentId`）
   * @param studentId Key 绑定的学生ID，注：身份来源，不接受请求体覆盖
   * @param reqId 请求日志ID
   * @returns 上传结果
   */
  @Post()
  @RequireScope(SCOPE_WQ_WRITE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: CAPTURE_MAX_BYTES, files: 1 },
    }),
  )
  upload(
    @UploadedFile() file: UploadedImageFile | undefined,
    @Body() values: CaptureCreateDto,
    @StudentKeyId() studentId: number,
    @ReqId() reqId: number,
  ) {
    return this.captureSrv.upload(file, values, studentId, reqId);
  }

  /**
   * 连通性自检
   *
   * 学生填完 `apiBaseUrl` + `studentKey` 后立刻调一次，当场看到「已连接：某某」。
   * 没有这个接口，配错 Key 或地址要等到传完一整页、识别完 6 题才报错，
   * 那时学生会以为"系统坏了"。
   *
   * @param studentId Key 对应的学生ID
   * @param scopes 本次 Key 的授权范围
   * @returns 连通结果
   */
  @Get('ping')
  @RequireScope(SCOPE_WQ_WRITE)
  async ping(
    @StudentKeyId() studentId: number,
    @ApiScopes() scopes: string[],
  ) {
    const student = await this.studentSrv.showById(studentId);
    return {
      ok: true,
      studentId,
      studentName: student?.name ?? '',
      scopes,
    };
  }
}
