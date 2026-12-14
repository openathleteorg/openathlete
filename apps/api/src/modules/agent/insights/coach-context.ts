import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { cut } from './training-log';

/** The coach's private notes about an athlete, as a prompt block */
export async function coachNotesBlock(
  prisma: PrismaService,
  coachUserId: number,
  athleteId: number,
): Promise<string> {
  const notes = await prisma.coachNote.findMany({
    where: { coachUserId, athleteId },
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
    take: 12,
    select: { title: true, content: true },
  });
  return notes.length
    ? notes
        .map((note) => `- "${cut(note.title, 80)}": "${cut(note.content)}"`)
        .join('\n')
    : 'None yet.';
}

/**
 * The private conversations between the coach and the athlete (not the
 * comments on activities, which the training log carries), oldest first.
 */
export async function conversationBlock(
  prisma: PrismaService,
  coachUserId: number,
  athleteUserId: number,
  since: Date,
): Promise<string> {
  const messages = await prisma.message.findMany({
    where: {
      createdAt: { gte: since },
      // Not the automatic "activity done" lines of the chat
      activityNotice: null,
      senderId: { in: [coachUserId, athleteUserId] },
      thread: {
        eventActivityId: null,
        eventTraining: null,
        AND: [
          { participants: { some: { userId: coachUserId } } },
          { participants: { some: { userId: athleteUserId } } },
        ],
        // A group conversation is not theirs alone to quote
        participants: {
          every: { userId: { in: [coachUserId, athleteUserId] } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { content: true, senderId: true, createdAt: true },
  });
  return messages
    .reverse()
    .map(
      (message) =>
        `- ${message.createdAt.toISOString().slice(0, 10)} ${message.senderId === coachUserId ? 'coach' : 'athlete'}: "${cut(message.content, 400)}"`,
    )
    .join('\n');
}

/** How the coach writes: their latest messages to anyone */
export async function coachToneBlock(
  prisma: PrismaService,
  coachUserId: number,
): Promise<string> {
  const messages = await prisma.message.findMany({
    where: { senderId: coachUserId, activityNotice: null },
    orderBy: { createdAt: 'desc' },
    take: 8,
    select: { content: true },
  });
  return messages
    .map((message) => `- "${cut(message.content, 300)}"`)
    .join('\n');
}
