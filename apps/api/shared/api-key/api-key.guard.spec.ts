// 外部依赖
import {
  ExecutionContext,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
// 内部依赖
import type { AppRequest } from '../common/request.types.js';
import { API_KEY_SCOPE, SCOPE_WQ_WRITE } from './api-key.constant.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { ApiKeyIdentity, ApiKeyService } from './api-key.service.js';

/**
 * 构造请求替身
 *
 * @param headers 请求头
 * @returns 请求替身与它的 params 对象（断言原地写回用）
 */
function requestOf(headers: Record<string, string>) {
  /** 路由参数对象，注：守卫必须原地写它，不能重建 */
  const params: Record<string, unknown> = {};
  return { req: { headers, params } as unknown as AppRequest, params };
}

/**
 * 构造执行上下文替身
 *
 * @param req 请求替身
 * @returns 执行上下文
 */
function contextOf(req: unknown): ExecutionContext {
  /** 控制器 */
  class CaptureController {}
  /** 处理器 */
  function ping() {
    return undefined;
  }
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
    getClass: () => CaptureController,
    getHandler: () => ping,
  } as unknown as ExecutionContext;
}

/**
 * 组装被测守卫
 *
 * @param options scope 声明与校验结果
 * @returns 被测守卫与替身
 */
function serviceOf(
  options: { scope?: string; identity?: ApiKeyIdentity | null } = {},
) {
  /** 反射器替身 */
  const reflector = {
    getAllAndOverride: vi.fn((key: string, _targets: unknown[]) =>
      key === API_KEY_SCOPE ? options.scope : undefined,
    ),
  };
  /** Key 服务替身 */
  const apiKeySrv = {
    verify: vi.fn(
      async (_key: string) =>
        options.identity === undefined
          ? { id: 7, studentId: 1, scopes: [SCOPE_WQ_WRITE], lastUsedAt: 0 }
          : options.identity,
    ),
    touch: vi.fn(async (_id: number, _lastUsedAt: number) => true),
  };
  /** 被测守卫 */
  const guard = new ApiKeyGuard(
    reflector as unknown as Reflector,
    apiKeySrv as unknown as ApiKeyService,
  );
  return { guard, reflector, apiKeySrv };
}

describe('ApiKeyGuard', () => {
  it('没有 X-Api-Key → 401，且不查库', async () => {
    const { guard, apiKeySrv } = serviceOf();
    const { req } = requestOf({});
    await expect(guard.canActivate(contextOf(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(apiKeySrv.verify).not.toHaveBeenCalled();
  });

  it('前缀不是 wqk_ → 401，且不查库（挡掉把 JWT 塞进 Key 头的误用）', async () => {
    const { guard, apiKeySrv } = serviceOf();
    const { req } = requestOf({ 'x-api-key': 'Bearer abc' });
    await expect(guard.canActivate(contextOf(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(apiKeySrv.verify).not.toHaveBeenCalled();
  });

  it('Key 无效（查不到 / 已撤销 / 已过期）→ 401', async () => {
    const { guard } = serviceOf({ identity: null });
    const { req } = requestOf({ 'x-api-key': 'wqk_abc' });
    /** 捕获的异常 */
    const error = await guard
      .canActivate(contextOf(req))
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as HttpException).message).toBe('访问密钥无效');
  });

  it('scope 不匹配 → 403（Key 有效但权限不够，与"Key 无效"区分开）', async () => {
    const { guard } = serviceOf({
      scope: 'wq:read',
      identity: { id: 7, studentId: 1, scopes: [SCOPE_WQ_WRITE], lastUsedAt: 0 },
    });
    const { req } = requestOf({ 'x-api-key': 'wqk_abc' });
    await expect(guard.canActivate(contextOf(req))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('路由未声明 scope 时不校验 scope', async () => {
    const { guard } = serviceOf({
      identity: { id: 7, studentId: 1, scopes: [], lastUsedAt: 0 },
    });
    const { req } = requestOf({ 'x-api-key': 'wqk_abc' });
    await expect(guard.canActivate(contextOf(req))).resolves.toBe(true);
  });

  it('成功时把 studentId 原地写进 req.params（同一对象引用，防回归）', async () => {
    const { guard } = serviceOf();
    const { req, params } = requestOf({ 'x-api-key': 'wqk_abc' });
    await expect(guard.canActivate(contextOf(req))).resolves.toBe(true);
    // 注：重建 params 对象会让下游的 @StudentKeyId() 拿到旧对象（TokenGuard 踩过的同一个坑）
    expect(req.params).toBe(params);
    expect(params['studentId']).toBe(1);
    expect(req.apiScopes).toEqual([SCOPE_WQ_WRITE]);
  });

  it('通过后异步更新最近使用时间，不阻塞请求', async () => {
    const { guard, apiKeySrv } = serviceOf();
    const { req } = requestOf({ 'x-api-key': 'wqk_abc' });
    await guard.canActivate(contextOf(req));
    expect(apiKeySrv.touch).toHaveBeenCalledWith(7, 0);
  });
});
