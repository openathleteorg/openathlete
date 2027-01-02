import { Server, Socket } from 'socket.io';
import { z } from 'zod';

import { Logger, OnModuleInit, UseGuards } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';

import { corsOriginValidator } from 'src/common/utils/cors.util';
import { CoachingEndedEvent } from 'src/events';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { WsJwtAuthGuard } from 'src/modules/messages/guards/ws-jwt-auth.guard';
import { WsZodValidationPipe } from 'src/modules/messages/pipes/ws-zod-validation.pipe';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { WebSocketRedisService } from '../../websocket/websocket-redis.service';

export const calendarSubscribeSchema = z.object({
  athleteId: z.number().int().positive().optional(),
});

@WebSocketGateway({
  cors: {
    origin: corsOriginValidator,
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  },
  namespace: '/calendar',
  transports: ['polling', 'websocket'],
  allowEIO3: true,
  // Improved connection stability settings
  pingTimeout: 60000, // 60 seconds - time to wait for pong response
  pingInterval: 25000, // 25 seconds - interval between pings
  // Allow reconnection with exponential backoff
  connectTimeout: 45000, // 45 seconds - connection timeout
})
export class CalendarGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit
{
  private readonly logger = new Logger(CalendarGateway.name);
  @WebSocketServer()
  server!: Server;

  // Map to track user sockets: userId -> Set of socket IDs
  private userSockets = new Map<number, Set<string>>();

  constructor(
    private webSocketRedisService: WebSocketRedisService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    const adapter = this.webSocketRedisService.getAdapter();
    if (adapter && this.server) {
      const mainServer = (this.server as unknown as { server: Server }).server;
      if (mainServer && typeof mainServer.adapter === 'function') {
        mainServer.adapter(adapter);
      }
    }
  }

  handleConnection(_: Socket) {
    // Authentication happens on first message, not on connection
  }

  handleDisconnect(client: Socket) {
    const user = client.data.user as AuthUser | undefined;
    if (user?.userId) {
      const sockets = this.userSockets.get(user.userId);
      if (sockets) {
        sockets.delete(client.id);
        if (sockets.size === 0) {
          this.userSockets.delete(user.userId);
        }
      }
    }
  }

  @UseGuards(WsJwtAuthGuard)
  @SubscribeMessage('subscribe')
  async handleSubscribe(
    @MessageBody(new WsZodValidationPipe(calendarSubscribeSchema))
    data: z.infer<typeof calendarSubscribeSchema>,
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const user = client.data.user as AuthUser;
      if (!user) {
        client.emit('error', { error: 'Unauthorized' });
        return;
      }

      // Their own athlete by default, else one they are or coach
      const { userId } = user;
      const athlete = await this.prisma.athlete.findFirst({
        where:
          data.athleteId === undefined
            ? { userId }
            : {
                athleteId: data.athleteId,
                OR: [{ userId }, { coachAthletes: { some: { userId } } }],
              },
        select: { athleteId: true },
      });
      if (data.athleteId !== undefined && !athlete) {
        client.emit('error', { error: 'Forbidden' });
        return;
      }

      // Track user socket
      if (!this.userSockets.has(user.userId)) {
        this.userSockets.set(user.userId, new Set());
      }
      this.userSockets.get(user.userId)!.add(client.id);

      // Join room for athlete-specific updates
      if (athlete) {
        // So that every instance can find the user's sockets
        client.join(`user:${user.userId}`);
        client.join(`athlete:${athlete.athleteId}`);
        client.emit('subscribed', athlete);
      } else {
        client.emit('subscribed', {});
      }
    } catch (error) {
      this.logger.error(
        `Error in handleSubscribe: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      client.emit('error', {
        error: 'Failed to subscribe',
      });
    }
  }

  /** The right to follow an athlete is checked on joining their room only */
  @OnEvent(CoachingEndedEvent.SLUG)
  leaveEndedCoaching({ payload }: CoachingEndedEvent) {
    for (const { userId, athleteId } of payload.pairs) {
      this.server?.in(`user:${userId}`).socketsLeave(`athlete:${athleteId}`);
    }
  }

  @UseGuards(WsJwtAuthGuard)
  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(
    @MessageBody() data: { athleteId?: number },
    @ConnectedSocket() client: Socket,
  ) {
    const athleteId = data.athleteId;
    if (athleteId) {
      client.leave(`athlete:${athleteId}`);
      client.emit('unsubscribed', { athleteId });
    }
  }

  // Broadcast to all clients subscribed to an athlete
  broadcastToAthlete(
    athleteId: number,
    event: string,
    data: Record<string, unknown>,
  ) {
    this.server.to(`athlete:${athleteId}`).emit(event, data);
  }

  // Broadcast to all clients subscribed to a user
  broadcastToUser(
    userId: number,
    event: string,
    data: Record<string, unknown>,
  ) {
    const sockets = this.userSockets.get(userId);
    if (sockets) {
      sockets.forEach((socketId) => {
        this.server.to(socketId).emit(event, data);
      });
    }
  }
}
