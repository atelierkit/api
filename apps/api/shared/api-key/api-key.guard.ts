// 外部依赖
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
// 内部依赖
import type { AppRequest } from '../common/request.types.js';
import { API_KEY_PREFIX, API_KEY_SCOPE } from './api-key.constant.js';
import { ApiKeyService } from './api-key.service.js';

/**
 * 学生 API Key 守卫
 *
 * 只挂在标注了 `@ApiKeyOnly()` 的路由上，**不是全局守卫** —— 全局化等于给所有接口
 * 开了一条"没有 JWT 也能进"的旁路。
 *
 * 身份**只来自 Key**：项目从不用前端传来的学生ID做身份，请求体里的 `studentId`
 * 最多做一致性校验（不一致 403），从根上避免"改个数字就改别人数据"。
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  /**
   * 构造函数
   *
   * @param reflector 反射器，注：读 `@RequireScope()` 的声明
   * @param apiKeySrv Key 服务
   */
  constructor(
    private readonly reflector: Reflector,
    private readonly apiKeySrv: ApiKeyService,
  ) {}

  /**
   * 路由守卫函数
   *
   * @param context 执行上下文
   * @returns 守卫通过标记
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    /** 请求上下文 */
    const req = context.switchToHttp().getRequest<AppRequest>();
    /** 消息头中的 Key */
    const raw = req.headers['x-api-key'];
    if (typeof raw !== 'string' || !raw.startsWith(API_KEY_PREFIX)) {
      throw new UnauthorizedException('缺少访问密钥');
    }
    /** 校验结果，注：查不到 / 已撤销 / 已过期 一律 null，不区分原因，避免帮人试探 Key 状态 */
    const record = await this.apiKeySrv.verify(raw);
    if (!record) {
      throw new UnauthorizedException('访问密钥无效');
    }
    /** 该路由要求的 scope，注：方法级声明优先于类级，未声明则不校验 */
    const scope = this.reflector.getAllAndOverride<string>(API_KEY_SCOPE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (scope && !record.scopes.includes(scope)) {
      throw new ForbiddenException('密钥权限不足');
    }
    // 注：必须原地写回 `req.params` 同一对象（`@StudentKeyId()` 从它取值）。
    // 声明类型是 string 字典，这里存的是数字，故显式断言 —— 不要改成"重新赋值 req.params"，
    // 那样下游拿到的还是旧对象（TokenGuard 里踩过同样的坑，注释也写在那儿）
    (req.params as Record<string, unknown>).studentId = record.studentId;
    req.apiScopes = record.scopes;
    // 注：不 await —— 记用量失败不能影响正常请求，`touch` 内部已捕获异常并只记 warn
    void this.apiKeySrv.touch(record.id, record.lastUsedAt);
    return true;
  }
}
