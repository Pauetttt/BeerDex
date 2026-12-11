import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { AppDatabase, schema } from '../db';
import { HttpError } from '../utils/httpError';
import { getAcceptedFriendIds } from './achievementEngine';

export type ActivityEventType =
  | 'beer_five_star'
  | 'brand_completed'
  | 'achievement_unlocked'
  | 'taberna_milestone'
  | 'taberna_level_up';

export type CheerReaction = 'beer' | 'fire' | 'crown';

export interface ActivityFeedItemDto {
  id: number;
  eventType: ActivityEventType;
  createdAt: string;
  actor: {
    id: string;
    username: string;
    iconUrl: string;
  };
  taberna: {
    id: string;
    name: string;
  } | null;
  payload: Record<string, unknown>;
  cheersCount: number;
  myReaction: CheerReaction | null;
}

export async function recordActivityEvent(
  db: AppDatabase,
  params: {
    userId: string;
    tabernaId?: string | null;
    eventType: ActivityEventType;
    payload: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await db.insert(schema.activityEvents).values({
      userId: params.userId,
      tabernaId: params.tabernaId ?? null,
      eventType: params.eventType,
      payloadJson: params.payload,
    });
  } catch (err) {
    console.error('[Activity] Error registrando evento de actividad:', err);
  }
}

export async function getFeedForUser(
  db: AppDatabase,
  userId: string,
  scope: 'all' | 'friends' | 'tabernas' = 'all',
  limit = 30
): Promise<ActivityFeedItemDto[]> {
  const safeLimit = Math.max(1, Math.min(50, limit));
  const [friendIds, memberships] = await Promise.all([
    getAcceptedFriendIds(db, userId),
    db
      .select({ tabernaId: schema.tabernaMembers.tabernaId })
      .from(schema.tabernaMembers)
      .where(eq(schema.tabernaMembers.userId, userId)),
  ]);

  const personalActorIds = [userId, ...friendIds];
  const userTabernaIds = memberships.map((m) => m.tabernaId);

  const personalCondition = and(
    inArray(schema.activityEvents.userId, personalActorIds),
    isNull(schema.activityEvents.tabernaId)
  );
  const tabernaCondition =
    userTabernaIds.length > 0
      ? inArray(schema.activityEvents.tabernaId, userTabernaIds)
      : undefined;

  let whereClause;
  if (scope === 'friends') {
    whereClause = personalCondition;
  } else if (scope === 'tabernas') {
    if (!tabernaCondition) return [];
    whereClause = tabernaCondition;
  } else {
    whereClause = tabernaCondition
      ? or(personalCondition, tabernaCondition)
      : personalCondition;
  }

  const events = await db
    .select({
      id: schema.activityEvents.id,
      userId: schema.activityEvents.userId,
      tabernaId: schema.activityEvents.tabernaId,
      eventType: schema.activityEvents.eventType,
      payloadJson: schema.activityEvents.payloadJson,
      createdAt: schema.activityEvents.createdAt,
      username: schema.users.username,
      iconUrl: schema.icons.imageUrl,
      tabernaName: schema.tabernas.name,
    })
    .from(schema.activityEvents)
    .innerJoin(schema.users, eq(schema.activityEvents.userId, schema.users.id))
    .innerJoin(schema.icons, eq(schema.users.equippedIconId, schema.icons.id))
    .leftJoin(schema.tabernas, eq(schema.activityEvents.tabernaId, schema.tabernas.id))
    .where(whereClause)
    .orderBy(desc(schema.activityEvents.createdAt), desc(schema.activityEvents.id))
    .limit(safeLimit);

  if (events.length === 0) return [];

  const eventIds = events.map((e) => e.id);
  const cheerRows = await db
    .select({
      eventId: schema.activityCheers.eventId,
      userId: schema.activityCheers.userId,
      reaction: schema.activityCheers.reaction,
    })
    .from(schema.activityCheers)
    .where(inArray(schema.activityCheers.eventId, eventIds));

  const cheersCountByEvent = new Map<number, number>();
  const myReactionByEvent = new Map<number, CheerReaction>();

  for (const ch of cheerRows) {
    cheersCountByEvent.set(ch.eventId, (cheersCountByEvent.get(ch.eventId) ?? 0) + 1);
    if (ch.userId === userId) {
      myReactionByEvent.set(ch.eventId, (ch.reaction as CheerReaction) || 'beer');
    }
  }

  return events.map((ev) => ({
    id: ev.id,
    eventType: ev.eventType as ActivityEventType,
    createdAt: new Date(ev.createdAt).toISOString(),
    actor: {
      id: ev.userId,
      username: ev.username,
      iconUrl: ev.iconUrl,
    },
    taberna: ev.tabernaId
      ? { id: ev.tabernaId, name: ev.tabernaName || 'Taberna' }
      : null,
    payload: (ev.payloadJson || {}) as Record<string, unknown>,
    cheersCount: cheersCountByEvent.get(ev.id) ?? 0,
    myReaction: myReactionByEvent.get(ev.id) ?? null,
  }));
}

export async function toggleCheer(
  db: AppDatabase,
  userId: string,
  eventId: number,
  reaction: CheerReaction = 'beer'
): Promise<{
  eventId: number;
  cheered: boolean;
  reaction: CheerReaction | null;
  cheersCount: number;
}> {
  const [ev] = await db
    .select()
    .from(schema.activityEvents)
    .where(eq(schema.activityEvents.id, eventId));

  if (!ev) {
    throw new HttpError(404, 'Evento no encontrado.');
  }

  // Verificar visibilidad: actor propio, amigo aceptado o miembro de la Taberna
  let allowed = ev.userId === userId;
  if (!allowed && ev.tabernaId) {
    const [member] = await db
      .select({ userId: schema.tabernaMembers.userId })
      .from(schema.tabernaMembers)
      .where(
        and(
          eq(schema.tabernaMembers.tabernaId, ev.tabernaId),
          eq(schema.tabernaMembers.userId, userId)
        )
      );
    allowed = Boolean(member);
  }
  if (!allowed) {
    const friendIds = await getAcceptedFriendIds(db, userId);
    allowed = friendIds.includes(ev.userId);
  }

  if (!allowed) {
    throw new HttpError(403, 'No tienes permiso para reaccionar a este evento.');
  }

  const [existing] = await db
    .select()
    .from(schema.activityCheers)
    .where(
      and(
        eq(schema.activityCheers.eventId, eventId),
        eq(schema.activityCheers.userId, userId)
      )
    );

  let cheered = true;
  let finalReaction: CheerReaction | null = reaction;

  if (existing && existing.reaction === reaction) {
    await db
      .delete(schema.activityCheers)
      .where(
        and(
          eq(schema.activityCheers.eventId, eventId),
          eq(schema.activityCheers.userId, userId)
        )
      );
    cheered = false;
    finalReaction = null;
  } else if (existing) {
    await db
      .update(schema.activityCheers)
      .set({ reaction })
      .where(
        and(
          eq(schema.activityCheers.eventId, eventId),
          eq(schema.activityCheers.userId, userId)
        )
      );
  } else {
    await db
      .insert(schema.activityCheers)
      .values({ eventId, userId, reaction })
      .onConflictDoNothing();
  }

  const allCheers = await db
    .select({ userId: schema.activityCheers.userId })
    .from(schema.activityCheers)
    .where(eq(schema.activityCheers.eventId, eventId));

  return {
    eventId,
    cheered,
    reaction: finalReaction,
    cheersCount: allCheers.length,
  };
}
