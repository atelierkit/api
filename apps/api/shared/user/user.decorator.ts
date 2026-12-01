// 外部依赖
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
// 内部依赖
import type { AppRequest } from '../common/request.types.js';
/** 用户ID装饰器 */
export const UserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): number => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    return Number(request.user?.id ?? 0);
  },
);

/**
 * 当前用户的角色列表
 *
 * 注：角色由 `TokenGuard` 在鉴权时挂到 `request.user.roles` 上，这里只读不查库。
 * 需要「按操作者角色决定写什么值」的场景（如掌握来源）用它，
 * 不要为了拿角色再注入一次 `UserService`。
 */
export const UserRoles = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string[] => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    const roles = request.user?.roles;
    return Array.isArray(roles) ? (roles as string[]) : [];
  },
);
