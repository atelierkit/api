// 外部依赖
import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
// 内部依赖
import type { AppRequest } from '../common/request.types.js';
import { API_KEY_ONLY, API_KEY_SCOPE } from './api-key.constant.js';

/**
 * 标记该路由只走 API Key 通道
 *
 * 注：`TokenGuard` 是全局守卫，除 `/passport` 外一律要求 `token` 头；
 * 学生端没有 JWT，只能靠这个**显式标记**放行。
 * 不要改成"带了 `X-Api-Key` 就跳过" —— 那样随便塞一个假 Key 就能绕过登录态
 */
export const ApiKeyOnly = () => SetMetadata(API_KEY_ONLY, true);

/**
 * 声明该路由要求的 scope
 *
 * @param scope scope 常量（`SCOPE_WQ_WRITE` 等）
 */
export const RequireScope = (scope: string) => SetMetadata(API_KEY_SCOPE, scope);

/**
 * 取 API Key 通道识别出的学生ID
 *
 * 注：值由 `ApiKeyGuard` 写进 `req.params.studentId`（原地写回），
 * 只来自 Key，不来自请求体 —— 请求体里的 `studentId` 只做一致性校验
 */
export const StudentKeyId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): number => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    return Number(request.params?.['studentId'] ?? 0);
  },
);

/**
 * 取本次请求 Key 的授权范围
 *
 * 注：`ApiKeyGuard` 写入。用于自检接口把 scopes 回给客户端，别拿来做权限判断 ——
 * 权限判断在守卫里已经按 `@RequireScope()` 做完了
 */
export const ApiScopes = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string[] => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    return request.apiScopes ?? [];
  },
);
