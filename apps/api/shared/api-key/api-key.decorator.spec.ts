// 外部依赖
import 'reflect-metadata';
import { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
// 内部依赖
import { API_KEY_ONLY, API_KEY_SCOPE, SCOPE_WQ_WRITE } from './api-key.constant.js';
import {
  ApiKeyOnly,
  ApiScopes,
  RequireScope,
  StudentKeyId,
} from './api-key.decorator.js';

/** 参数装饰器注册的取值工厂 */
type ParamFactory = (data: unknown, ctx: ExecutionContext) => unknown;

/**
 * 构造执行上下文替身
 *
 * @param request 请求替身
 * @returns 执行上下文
 */
function contextOf(request: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

/**
 * 取出参数装饰器注册的取值工厂
 *
 * 注：`createParamDecorator` 返回的是「注册元数据的函数」，真正的取值工厂记录在
 * `ROUTE_ARGS_METADATA` 中，按 Nest 的注册方式手动调用一次后取出即可
 *
 * @param decorator 参数装饰器，如 `StudentKeyId()` 的返回值
 * @returns 取值工厂
 */
function factoryOf(decorator: ParameterDecorator): ParamFactory {
  /** 探测用控制器 */
  class Probe {
    /** 占位方法 */
    handler() {
      return undefined;
    }
  }
  decorator(Probe.prototype, 'handler', 0);
  /** 注册的参数元数据 */
  const metadata = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    Probe,
    'handler',
  ) as Record<string, { factory: ParamFactory }>;
  return Object.values(metadata)[0].factory;
}

describe('ApiKeyOnly', () => {
  it('往类上写 apiKeyOnly 标记，TokenGuard 只认这个', () => {
    /** 被标记的控制器 */
    @ApiKeyOnly()
    class Probe {}
    expect(Reflect.getMetadata(API_KEY_ONLY, Probe)).toBe(true);
  });
});

describe('RequireScope', () => {
  it('把 scope 写进方法元数据', () => {
    /** 被标记的控制器 */
    class Probe {
      /** 占位方法 */
      @RequireScope(SCOPE_WQ_WRITE)
      handler() {
        return undefined;
      }
    }
    // 注：方法装饰器把元数据写在**函数本身**上（descriptor.value），不是 prototype 上；
    // 取值时走描述符，避免直接引用未绑定的方法（lint 的 unbound-method）
    const handler = Object.getOwnPropertyDescriptor(Probe.prototype, 'handler')
      ?.value as () => void;
    expect(Reflect.getMetadata(API_KEY_SCOPE, handler)).toBe(SCOPE_WQ_WRITE);
  });
});

describe('StudentKeyId', () => {
  it('取守卫写进 req.params 的学生ID', () => {
    expect(
      factoryOf(StudentKeyId())(undefined, contextOf({ params: { studentId: 3 } })),
    ).toBe(3);
  });

  it('守卫没写时（字符串形式也算）转成数字，缺失则 0', () => {
    expect(
      factoryOf(StudentKeyId())(undefined, contextOf({ params: { studentId: '5' } })),
    ).toBe(5);
    // 注：拿不到身份必须回 0，交给下游判 404/401，不能是 NaN —— NaN 会让 SQL 参数变成 null
    expect(factoryOf(StudentKeyId())(undefined, contextOf({ params: {} }))).toBe(0);
    expect(factoryOf(StudentKeyId())(undefined, contextOf({}))).toBe(0);
  });
});

describe('ApiScopes', () => {
  it('取守卫写入的授权范围', () => {
    expect(
      factoryOf(ApiScopes())(undefined, contextOf({ apiScopes: ['wq:read'] })),
    ).toEqual(['wq:read']);
  });

  it('守卫没写时返回空数组，而不是 undefined', () => {
    expect(factoryOf(ApiScopes())(undefined, contextOf({}))).toEqual([]);
  });
});
