import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppCapabilities } from '../types/domain.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });
dotenv.config();

export interface ServerConfig {
  rootDir: string;
  port: number;
  nodeEnv: string;
  clientOrigin: string;
  groqApiKey: string;
  groqReasoningModel: string;
  groqVisionModel: string;
  groqTranscriptionModel: string;
  firebaseProjectId: string;
  firebaseStorageBucket: string;
  googleApplicationCredentials: string;
  firebaseServiceAccountJson: string;
  allowLocalDevFallback: boolean;
  localAuthSecret: string;
  localDataDir: string;
}

export function loadConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const allowFallbackEnv = process.env.ALLOW_LOCAL_DEV_FALLBACK;
  const allowLocalDevFallback =
    allowFallbackEnv !== undefined
      ? allowFallbackEnv.toLowerCase() === 'true'
      : nodeEnv !== 'production';
  const localAuthSecret =
    process.env.LOCAL_AUTH_SECRET || 'meditrace-local-dev-secret-do-not-use-in-prod';

  if (nodeEnv === 'production' && allowLocalDevFallback && !process.env.LOCAL_AUTH_SECRET) {
    throw new Error(
      'LOCAL_AUTH_SECRET must be explicitly configured when local development fallback is enabled in production.'
    );
  }
  if (nodeEnv === 'production' && !allowLocalDevFallback) {
    const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
    const firebaseServiceAccountJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    const googleApplicationCredentials = (
      process.env.GOOGLE_APPLICATION_CREDENTIALS || ''
    ).trim();
    if (
      !firebaseProjectId ||
      (!firebaseServiceAccountJson &&
        !googleApplicationCredentials &&
        !process.env.GOOGLE_APPLICATION_CREDENTIALS &&
        !process.env.FIREBASE_CONFIG)
    ) {
      throw new Error(
        'Production mode requires Firebase project and Admin credentials; set FIREBASE_PROJECT_ID and FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS.'
      );
    }
  }

  return {
    rootDir: ROOT_DIR,
    port: Number(process.env.PORT || 4000),
    nodeEnv,
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqReasoningModel: (
      process.env.GROQ_REASONING_MODEL || 'openai/gpt-oss-120b'
    ).trim(),
    groqVisionModel: (
      process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b'
    ).trim(),
    groqTranscriptionModel: (
      process.env.GROQ_TRANSCRIPTION_MODEL || 'whisper-large-v3-turbo'
    ).trim(),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || '').trim(),
    firebaseStorageBucket: (process.env.FIREBASE_STORAGE_BUCKET || '').trim(),
    googleApplicationCredentials: (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim(),
    firebaseServiceAccountJson: (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim(),
    allowLocalDevFallback,
    localAuthSecret,
    localDataDir: path.resolve(
      process.env.LOCAL_DATA_DIR || path.join(ROOT_DIR, '.local-data')
    ),
  };
}

export const config = loadConfig();

export function hasFirebaseAdminCredentials(cfg: ServerConfig = config): boolean {
  return Boolean(
    cfg.firebaseServiceAccountJson ||
      cfg.googleApplicationCredentials ||
      cfg.firebaseProjectId
  );
}

export function getCapabilities(cfg: ServerConfig = config): AppCapabilities {
  const firebaseConfigured = hasFirebaseAdminCredentials(cfg);
  const storageConfigured = firebaseConfigured && Boolean(cfg.firebaseStorageBucket || cfg.firebaseProjectId);
  const groqConfigured = Boolean(cfg.groqApiKey);

  const missingServices: string[] = [];
  if (!firebaseConfigured) {
    missingServices.push(
      'Firebase Admin credentials (FIREBASE_PROJECT_ID + GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_SERVICE_ACCOUNT_JSON)'
    );
  }
  if (!groqConfigured) {
    missingServices.push('Groq API key (GROQ_API_KEY)');
  }

  return {
    firebaseAuthEnabled: firebaseConfigured,
    firestoreEnabled: firebaseConfigured,
    firebaseStorageEnabled: storageConfigured,
    groqEnabled: groqConfigured,
    localDevMode: !firebaseConfigured || !groqConfigured,
    reasoningModel: cfg.groqReasoningModel,
    visionModel: cfg.groqVisionModel,
    transcriptionModel: cfg.groqTranscriptionModel,
    missingServices,
  };
}
