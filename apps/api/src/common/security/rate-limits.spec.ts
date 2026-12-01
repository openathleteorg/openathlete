import request from 'supertest';

import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Injectable,
  Post,
  UseGuards,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  SkipThrottle,
  Throttle,
  ThrottlerGuard,
  ThrottlerModule,
} from '@nestjs/throttler';

import { DEFAULT_RATE_LIMIT, RATE_LIMITS } from './rate-limits';
import { UserThrottlerGuard } from './user-throttler.guard';

@Controller()
class TestController {
  @Throttle(RATE_LIMITS.login)
  @Post('login')
  login() {
    return 'ok';
  }

  @SkipThrottle()
  @Post('webhook')
  webhook() {
    return 'ok';
  }

  @Get('default')
  default() {
    return 'ok';
  }
}

describe('rate limits', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(DEFAULT_RATE_LIMIT)],
      controllers: [TestController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  async function statuses(method: 'get' | 'post', path: string, n: number) {
    const codes: number[] = [];
    for (let i = 0; i < n; i++) {
      codes.push((await request(app.getHttpServer())[method](path)).status);
    }
    return codes;
  }

  it('blocks the 11th login attempt within a minute', async () => {
    const codes = await statuses('post', '/login', 11);
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('never throttles routes marked @SkipThrottle', async () => {
    const codes = await statuses('post', '/webhook', 50);
    expect(codes.every((c) => c === 201)).toBe(true);
  });

  it('applies the generous default limit elsewhere', async () => {
    const codes = await statuses('get', '/default', 50);
    expect(codes.every((c) => c === 200)).toBe(true);
  });
});

describe('per-account rate limits', () => {
  let app: INestApplication;

  @Injectable()
  class FakeAuthGuard implements CanActivate {
    canActivate(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest();
      req.user = { userId: Number(req.headers['x-user']) };
      return true;
    }
  }

  @Controller()
  class InviteController {
    @UseGuards(FakeAuthGuard, UserThrottlerGuard)
    @Throttle(RATE_LIMITS.bulkInvitations)
    @Post('invite')
    invite() {
      return 'ok';
    }
  }

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(DEFAULT_RATE_LIMIT)],
      controllers: [InviteController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  const post = (user: number) =>
    request(app.getHttpServer()).post('/invite').set('x-user', String(user));

  it('counts bulk invitations per account', async () => {
    const limit = RATE_LIMITS.bulkInvitations.default.limit;
    for (let i = 0; i < limit; i++) expect((await post(1)).status).toBe(201);
    expect((await post(1)).status).toBe(429);
    // Another account behind the same address is not affected
    expect((await post(2)).status).toBe(201);
  });
});
