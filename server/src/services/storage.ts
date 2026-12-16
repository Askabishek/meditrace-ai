import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';
import { getFirebaseBucket, initFirebaseAdmin } from './firebaseAdmin.js';

export interface StorageRepository {
  saveFile(
    userId: string,
    documentId: string,
    fileName: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string>;
  readFile(storagePath: string): Promise<Buffer>;
  deleteFile(storagePath: string): Promise<void>;
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || 'document';
}

class FirebaseStorageRepository implements StorageRepository {
  async saveFile(
    userId: string,
    documentId: string,
    fileName: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string> {
    const safeName = sanitizeFileName(fileName);
    const storagePath = `users/${userId}/documents/${documentId}/${safeName}`;
    const bucket = getFirebaseBucket();
    const file = bucket.file(storagePath);
    await file.save(buffer, {
      resumable: false,
      metadata: {
        contentType: mimeType,
        metadata: {
          userId,
          documentId,
          privateAccess: 'owner-only',
        },
      },
    });
    return storagePath;
  }

  async readFile(storagePath: string): Promise<Buffer> {
    const bucket = getFirebaseBucket();
    const [data] = await bucket.file(storagePath).download();
    return data;
  }

  async deleteFile(storagePath: string): Promise<void> {
    const bucket = getFirebaseBucket();
    await bucket.file(storagePath).delete({ ignoreNotFound: true });
  }
}

export class LocalStorageRepository implements StorageRepository {
  private readonly uploadsDir: string;

  constructor(dataDir: string = config.localDataDir) {
    this.uploadsDir = path.resolve(dataDir, 'uploads');
    fs.mkdirSync(this.uploadsDir, { recursive: true });
  }

  private resolveSafePath(storagePath: string): string {
    const resolved = path.resolve(this.uploadsDir, storagePath);
    if (!resolved.startsWith(this.uploadsDir + path.sep)) {
      throw new Error('Invalid storage path');
    }
    return resolved;
  }

  async saveFile(
    userId: string,
    documentId: string,
    fileName: string,
    _mimeType: string,
    buffer: Buffer
  ): Promise<string> {
    const safeName = sanitizeFileName(fileName);
    const storagePath = `${userId}/documents/${documentId}/${safeName}`;
    const target = this.resolveSafePath(storagePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buffer);
    return storagePath;
  }

  async readFile(storagePath: string): Promise<Buffer> {
    const target = this.resolveSafePath(storagePath);
    return fs.readFileSync(target);
  }

  async deleteFile(storagePath: string): Promise<void> {
    const target = this.resolveSafePath(storagePath);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}

let cachedStorage: StorageRepository | null = null;

export function getStorageRepository(): StorageRepository {
  if (cachedStorage) return cachedStorage;
  if (initFirebaseAdmin() && (config.firebaseStorageBucket || config.firebaseProjectId)) {
    cachedStorage = new FirebaseStorageRepository();
    return cachedStorage;
  }
  if (!config.allowLocalDevFallback) {
    throw new Error('Firebase Storage is required in production.');
  }
  cachedStorage = new LocalStorageRepository();
  return cachedStorage;
}

export function resetStorageCacheForTests(): void {
  cachedStorage = null;
}
