import { eq } from 'drizzle-orm';
import { NextFunction, Response } from 'express';
import { getDb, schema } from '../db';
import { HttpError } from '../utils/httpError';
import { AuthenticatedRequest } from './authMiddleware';

export async function requireAdmin(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.userId) {
      next(new HttpError(401, 'Autenticación requerida.'));
      return;
    }

    const db = getDb();
    const [user] = await db
      .select({ isAdmin: schema.users.isAdmin })
      .from(schema.users)
      .where(eq(schema.users.id, req.userId));

    if (!user?.isAdmin) {
      next(
        new HttpError(
          403,
          'Acceso restringido a administradores del catálogo de BeerDex.'
        )
      );
      return;
    }

    next();
  } catch (err) {
    next(err);
  }
}
