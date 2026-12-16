import type { NextFunction, Request, Response } from 'express';
import type { AuthProviderType } from '../types/domain.js';
import { config, hasFirebaseAdminCredentials } from '../config/env.js';
import { getFirebaseAuth } from '../services/firebaseAdmin.js';
import { verifyLocalToken } from '../services/localAuth.js';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  authProvider: AuthProviderType;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  if (hasFirebaseAdminCredentials(config)) {
    try {
      const decoded = await getFirebaseAuth().verifyIdToken(token);
      const signInProvider = decoded.firebase?.sign_in_provider;
      req.user = {
        uid: decoded.uid,
        email: decoded.email || '',
        displayName: decoded.name || decoded.email?.split('@')[0] || 'MediTrace User',
        photoUrl: decoded.picture || null,
        authProvider: signInProvider === 'google.com' ? 'google' : 'password',
      };
      next();
      return;
    } catch {
      res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
      return;
    }
  }

  if (!config.allowLocalDevFallback) {
    res.status(503).json({ error: 'Authentication service is not configured.' });
    return;
  }

  const localPayload = verifyLocalToken(token);
  if (!localPayload) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }

  req.user = {
    uid: localPayload.uid,
    email: localPayload.email,
    displayName: localPayload.displayName,
    photoUrl: null,
    authProvider: localPayload.provider,
  };
  next();
}
