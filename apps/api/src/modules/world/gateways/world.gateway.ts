import { randomUUID } from 'node:crypto';
import { Server, Socket } from 'socket.io';

import {
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  UseGuards,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';

import {
  Feature,
  WORLD_TICK_MS,
  worldJoinDtoSchema,
  worldStateDtoSchema,
} from '@openathlete/shared';

import { corsOriginValidator } from 'src/common/utils/cors.util';
import { WsJwtAuthGuard } from 'src/modules/messages/guards/ws-jwt-auth.guard';

import { FeatureAccessService } from '../../subscription/services/feature-access.service';
import { WebSocketRedisService } from '../../websocket/websocket-redis.service';
import { WorldProgressService } from '../services/world-progress.service';
import { WorldRooms } from '../services/world-rooms';

const room = (routeId: string) => `world:${routeId}`;
/** A rider changes route at most this often, ms: each join reads the database */
const JOIN_EVERY_MS = 2000;

/**
 * OpenAthlete World's riders seeing each other. A rider joins a route's
 * room once (the token checked and their name read then, the only database
 * access), then sends their state now and then; the server sends each room
 * a snapshot of what changed every WORLD_TICK_MS. The states never touch
 * the database. Riders are known by an id drawn at each join, never by
 * their account's.
 */
@WebSocketGateway({
  cors: {
    origin: corsOriginValidator,
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  },
  // The connection's options are the server's, shared by every gateway
  namespace: '/world',
})
export class WorldGateway
  implements OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WorldGateway.name);
  @WebSocketServer()
  server!: Server;
  private readonly rooms = new WorldRooms();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly webSocketRedisService: WebSocketRedisService,
    private readonly progress: WorldProgressService,
    private readonly features: FeatureAccessService,
  ) {}

  onModuleInit() {
    const adapter = this.webSocketRedisService.getAdapter();
    if (adapter && this.server) {
      const mainServer = (this.server as unknown as { server: Server }).server;
      if (mainServer && typeof mainServer.adapter === 'function')
        mainServer.adapter(adapter);
    }
    this.timer = setInterval(() => this.tick(), WORLD_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private tick() {
    if (this.rooms.size === 0) return;
    for (const { routeId, snapshot } of this.rooms.tick(Date.now()))
      // Volatile: a snapshot a slow client misses is replaced by the next
      this.server.volatile.to(room(routeId)).emit('snapshot', snapshot);
  }

  handleDisconnect(client: Socket) {
    this.rooms.leave(client.id);
  }

  @UseGuards(WsJwtAuthGuard)
  @SubscribeMessage('join')
  async join(@MessageBody() body: unknown, @ConnectedSocket() client: Socket) {
    const parsed = worldJoinDtoSchema.safeParse(body);
    const user = client.data.user as { userId: number } | undefined;
    if (!parsed.success || !user) return { ok: false };
    const now = Date.now();
    const lastJoin = (client.data.worldJoinAt as number | undefined) ?? 0;
    if (now - lastJoin < JOIN_EVERY_MS) return { ok: false };
    client.data.worldJoinAt = now;
    if (!(await this.features.can(user.userId, Feature.WORLD)))
      return { ok: false };
    const name = await this.progress.shownName(user.userId);
    if (name === null) return { ok: false };
    for (const joined of client.rooms)
      if (joined.startsWith('world:')) await client.leave(joined);
    const id = randomUUID().slice(0, 8);
    this.rooms.join(client.id, parsed.data.routeId, {
      id,
      name: name.slice(0, 40),
      look: parsed.data.look,
    });
    await client.join(room(parsed.data.routeId));
    this.logger.debug(`A rider joined ${parsed.data.routeId}`);
    return {
      ok: true,
      id,
      roster: this.rooms.roster(parsed.data.routeId, client.id, Date.now()),
    };
  }

  /** A state: no guard, the rider was checked when joining */
  @SubscribeMessage('state')
  state(@MessageBody() body: unknown, @ConnectedSocket() client: Socket) {
    const parsed = worldStateDtoSchema.safeParse(body);
    if (parsed.success) this.rooms.update(client.id, parsed.data, Date.now());
  }

  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket) {
    const routeId = this.rooms.leave(client.id);
    if (routeId) await client.leave(room(routeId));
  }
}
