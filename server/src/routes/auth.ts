import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config, getCapabilities, hasFirebaseAdminCredentials } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository, getLocalRepository } from '../services/database.js';
import { hashPassword, signLocalToken, verifyPassword } from '../services/localAuth.js';
import type { UserProfile } from '../types/domain.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  displayName: z.string().min(2).max(80),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const loginAttempts = new Map<string, { count: number; retryAt: number }>();
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function isLoginAttemptBlocked(email: string): boolean {
  const now = Date.now();
  for (const [key, attempt] of loginAttempts) {
    if (attempt.retryAt <= now) {
      loginAttempts.delete(key);
    }
  }
  const attempt = loginAttempts.get(email);
  if (!attempt) return false;
  if (attempt.retryAt <= now) {
    loginAttempts.delete(email);
    return false;
  }
  return attempt.count >= LOGIN_LIMIT;
}

function recordFailedLogin(email: string): void {
  const now = Date.now();
  const attempt = loginAttempts.get(email);
  if (!attempt || attempt.retryAt <= now) {
    loginAttempts.set(email, { count: 1, retryAt: now + LOGIN_WINDOW_MS });
  } else {
    attempt.count += 1;
  }
}

function clearFailedLogins(email: string): void {
  loginAttempts.delete(email);
}

const profileUpdateSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  dateOfBirth: z.string().max(32).optional(),
  bloodType: z.string().max(16).optional(),
  emergencyContact: z.string().max(160).optional(),
});

async function ensureUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  authProvider: UserProfile['authProvider'];
}): Promise<UserProfile> {
  const db = getDatabaseRepository();
  const existing = await db.getUserProfile(params.uid);
  const now = new Date().toISOString();

  if (existing) {
    return db.upsertUserProfile({
      ...existing,
      email: params.email || existing.email,
      displayName: existing.displayName || params.displayName,
      photoUrl: params.photoUrl ?? existing.photoUrl,
      updatedAt: now,
    });
  }

  const profile: UserProfile = {
    uid: params.uid,
    email: params.email,
    displayName: params.displayName,
    photoUrl: params.photoUrl,
    authProvider: params.authProvider,
    dateOfBirth: '',
    bloodType: '',
    emergencyContact: '',
    createdAt: now,
    updatedAt: now,
  };
  return db.upsertUserProfile(profile);
}

// Local Dev Auth endpoints (active ONLY when Firebase Admin is not configured in dev)
authRouter.post('/register', async (req, res) => {
  if (hasFirebaseAdminCredentials(config) || !config.allowLocalDevFallback) {
    res.status(400).json({
      error: 'Direct registration endpoint disabled when Firebase Authentication is active.',
    });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const localRepo = getLocalRepository();
  if (localRepo.findLocalUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const now = new Date().toISOString();
  localRepo.saveLocalUser({
    uid,
    email,
    displayName: parsed.data.displayName.trim(),
    passwordHash: hashPassword(parsed.data.password),
    provider: 'password',
    createdAt: now,
  });

  const profile = await ensureUserProfile({
    uid,
    email,
    displayName: parsed.data.displayName.trim(),
    photoUrl: null,
    authProvider: 'password',
  });

  const token = signLocalToken({
    uid,
    email,
    displayName: profile.displayName,
    provider: 'password',
  });

  res.status(201).json({
    token,
    profile,
    capabilities: getCapabilities(),
  });
});

authRouter.post('/login', async (req, res) => {
  if (hasFirebaseAdminCredentials(config) || !config.allowLocalDevFallback) {
    res.status(400).json({
      error: 'Direct login endpoint disabled when Firebase Authentication is active.',
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (isLoginAttemptBlocked(email)) {
    res.status(429).json({ error: 'Too many login attempts. Try again later.' });
    return;
  }
  const localRepo = getLocalRepository();
  const user = localRepo.findLocalUserByEmail(email);

  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    recordFailedLogin(email);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  clearFailedLogins(email);

  const profile = await ensureUserProfile({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoUrl: null,
    authProvider: user.provider,
  });

  const token = signLocalToken({
    uid: user.uid,
    email: user.email,
    displayName: profile.displayName,
    provider: user.provider,
  });

  res.json({
    token,
    profile,
    capabilities: getCapabilities(),
  });
});

// Sync Firebase session into Firestore userProfiles
authRouter.post('/session', requireAuth, async (req, res) => {
  const user = req.user!;
  const profile = await ensureUserProfile({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoUrl: user.photoUrl,
    authProvider: user.authProvider,
  });

  res.json({
    profile,
    capabilities: getCapabilities(),
  });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = req.user!;
  const profile = await ensureUserProfile({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoUrl: user.photoUrl,
    authProvider: user.authProvider,
  });
  res.json({ profile, capabilities: getCapabilities() });
});

authRouter.patch('/profile', requireAuth, async (req, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    return;
  }
  const db = getDatabaseRepository();
  const updated = await db.updateUserProfile(req.user!.uid, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }
  res.json({ profile: updated });
});
