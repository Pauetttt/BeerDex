import { eq } from 'drizzle-orm';
import { NextFunction, Response } from 'express';
import { CURRENT_LEGAL_VERSION, isLegalAccepted } from '../config/legalPolicies';
import { getDb, schema } from '../db';
import { HttpError } from '../utils/httpError';
import { AuthenticatedRequest } from './authMiddleware';

export async function requireLegalAccepted(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) {
      next(new HttpError(401, 'Token de autenticación requerido.'));
      return;
    }

    const db = getDb();
    const [user] = await db
      .select({
        id: schema.users.id,
        acceptedLegalVersion: schema.users.acceptedLegalVersion,
        isAdultConfirmed: schema.users.isAdultConfirmed,
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId));

    if (!user) {
      next(new HttpError(401, 'Usuario no encontrado.'));
      return;
    }

    if (!isLegalAccepted(user)) {
      next(
        new HttpError(
          451,
          'Debes aceptar las políticas de Privacidad, Términos (+18) y Seguridad de BeerDex para usar la aplicación.',
          {
            legalAcceptanceRequired: true,
            requiredLegalVersion: CURRENT_LEGAL_VERSION,
          }
        )
      );
      return;
    }

    next();
  } catch (err) {
    next(err);
  }
}
