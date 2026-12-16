import admin from 'firebase-admin';
import fs from 'node:fs';
import { config, hasFirebaseAdminCredentials } from '../config/env.js';

let initialized = false;
let initAttempted = false;

export function initFirebaseAdmin(): boolean {
  if (initAttempted) {
    return initialized;
  }
  initAttempted = true;

  if (!hasFirebaseAdminCredentials(config)) {
    return false;
  }

  try {
    if (admin.apps.length > 0) {
      initialized = true;
      return true;
    }

    let credential: admin.credential.Credential | undefined;

    if (config.firebaseServiceAccountJson) {
      const parsed = JSON.parse(config.firebaseServiceAccountJson) as admin.ServiceAccount;
      credential = admin.credential.cert(parsed);
    } else if (config.googleApplicationCredentials && fs.existsSync(config.googleApplicationCredentials)) {
      const raw = fs.readFileSync(config.googleApplicationCredentials, 'utf-8');
      const parsed = JSON.parse(raw) as admin.ServiceAccount;
      credential = admin.credential.cert(parsed);
    }

    const storageBucket =
      config.firebaseStorageBucket ||
      (config.firebaseProjectId ? `${config.firebaseProjectId}.firebasestorage.app` : undefined);

    admin.initializeApp({
      ...(credential ? { credential } : {}),
      ...(config.firebaseProjectId ? { projectId: config.firebaseProjectId } : {}),
      ...(storageBucket ? { storageBucket } : {}),
    });

    initialized = true;
    return true;
  } catch (err) {
    console.error('[FirebaseAdmin] Initialization failed:', err);
    initialized = false;
    return false;
  }
}

export function getFirebaseAuth(): admin.auth.Auth {
  if (!initFirebaseAdmin()) {
    throw new Error('Firebase Admin Auth is not configured.');
  }
  return admin.auth();
}

export function getFirebaseDb(): admin.firestore.Firestore {
  if (!initFirebaseAdmin()) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }
  return admin.firestore();
}

export function getFirebaseBucket() {
  if (!initFirebaseAdmin()) {
    throw new Error('Firebase Admin Storage is not configured.');
  }
  return admin.storage().bucket();
}
