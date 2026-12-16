import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentActivity,
  ChatMessage,
  Conversation,
  ExtractedText,
  HealthContextEntry,
  MedicalDocument,
  Reminder,
  UserProfile,
} from '../types/domain.js';
import { config } from '../config/env.js';
import { getFirebaseDb, initFirebaseAdmin } from './firebaseAdmin.js';

export interface LocalAuthUser {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  provider: 'password' | 'local-dev';
  createdAt: string;
}

export interface DatabaseRepository {
  // User profiles
  getUserProfile(uid: string): Promise<UserProfile | null>;
  upsertUserProfile(profile: UserProfile): Promise<UserProfile>;
  updateUserProfile(
    uid: string,
    patch: Partial<Pick<UserProfile, 'displayName' | 'dateOfBirth' | 'bloodType' | 'emergencyContact' | 'photoUrl'>>
  ): Promise<UserProfile | null>;

  // Medical documents
  listDocuments(userId: string): Promise<MedicalDocument[]>;
  getDocument(userId: string, docId: string): Promise<MedicalDocument | null>;
  createDocument(doc: MedicalDocument): Promise<MedicalDocument>;
  updateDocument(
    userId: string,
    docId: string,
    patch: Partial<MedicalDocument>
  ): Promise<MedicalDocument | null>;
  deleteDocument(userId: string, docId: string): Promise<boolean>;

  // Extracted texts
  getExtractedText(userId: string, documentId: string): Promise<ExtractedText | null>;
  listExtractedTexts(userId: string): Promise<ExtractedText[]>;
  saveExtractedText(entry: ExtractedText): Promise<ExtractedText>;
  deleteExtractedTextByDocument(userId: string, documentId: string): Promise<void>;

  // Health contexts
  listHealthContexts(userId: string): Promise<HealthContextEntry[]>;
  getHealthContext(userId: string, entryId: string): Promise<HealthContextEntry | null>;
  createHealthContext(entry: HealthContextEntry): Promise<HealthContextEntry>;
  updateHealthContext(
    userId: string,
    entryId: string,
    patch: Partial<HealthContextEntry>
  ): Promise<HealthContextEntry | null>;
  deleteHealthContext(userId: string, entryId: string): Promise<boolean>;

  // Conversations & Messages
  listConversations(userId: string): Promise<Conversation[]>;
  getConversation(userId: string, convId: string): Promise<Conversation | null>;
  createConversation(conv: Conversation): Promise<Conversation>;
  updateConversation(
    userId: string,
    convId: string,
    patch: Partial<Conversation>
  ): Promise<Conversation | null>;
  deleteConversation(userId: string, convId: string): Promise<boolean>;

  listMessages(userId: string, conversationId: string): Promise<ChatMessage[]>;
  createMessage(msg: ChatMessage): Promise<ChatMessage>;

  // Reminders
  listReminders(userId: string): Promise<Reminder[]>;
  getReminder(userId: string, reminderId: string): Promise<Reminder | null>;
  createReminder(reminder: Reminder): Promise<Reminder>;
  updateReminder(
    userId: string,
    reminderId: string,
    patch: Partial<Reminder>
  ): Promise<Reminder | null>;
  deleteReminder(userId: string, reminderId: string): Promise<boolean>;

  // Agent Activities
  listAgentActivities(userId: string, limit?: number): Promise<AgentActivity[]>;
  createAgentActivity(activity: AgentActivity): Promise<AgentActivity>;
}

const COLLECTIONS = {
  userProfiles: 'userProfiles',
  medicalDocuments: 'medicalDocuments',
  extractedTexts: 'extractedTexts',
  healthContexts: 'healthContexts',
  conversations: 'conversations',
  messages: 'messages',
  reminders: 'reminders',
  agentActivities: 'agentActivities',
} as const;

class FirestoreRepository implements DatabaseRepository {
  private get db() {
    return getFirebaseDb();
  }

  private async listOwned<T>(
    collectionName: string,
    userId: string,
    orderField: string,
    direction: 'asc' | 'desc' = 'desc',
    limitCount?: number
  ): Promise<T[]> {
    let query = this.db
      .collection(collectionName)
      .where('userId', '==', userId)
      .orderBy(orderField, direction);
    if (limitCount) {
      query = query.limit(limitCount);
    }
    const snap = await query.get();
    return snap.docs.map((d) => d.data() as T);
  }

  private async getOwned<T extends { userId: string }>(
    collectionName: string,
    userId: string,
    id: string
  ): Promise<T | null> {
    const snap = await this.db.collection(collectionName).doc(id).get();
    if (!snap.exists) return null;
    const data = snap.data() as T;
    return data.userId === userId ? data : null;
  }

  private async updateOwned<T extends { userId: string }>(
    collectionName: string,
    userId: string,
    id: string,
    patch: Partial<T>
  ): Promise<T | null> {
    const ref = this.db.collection(collectionName).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    const existing = snap.data() as T;
    if (existing.userId !== userId) return null;
    const updated = { ...existing, ...patch, userId };
    await ref.set(updated, { merge: true });
    return updated;
  }

  private async deleteOwned(
    collectionName: string,
    userId: string,
    id: string
  ): Promise<boolean> {
    const ref = this.db.collection(collectionName).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    if ((snap.data() as { userId?: string }).userId !== userId) return false;
    await ref.delete();
    return true;
  }

  async getUserProfile(uid: string): Promise<UserProfile | null> {
    const snap = await this.db.collection(COLLECTIONS.userProfiles).doc(uid).get();
    return snap.exists ? (snap.data() as UserProfile) : null;
  }

  async upsertUserProfile(profile: UserProfile): Promise<UserProfile> {
    await this.db
      .collection(COLLECTIONS.userProfiles)
      .doc(profile.uid)
      .set(profile, { merge: true });
    return profile;
  }

  async updateUserProfile(
    uid: string,
    patch: Partial<Pick<UserProfile, 'displayName' | 'dateOfBirth' | 'bloodType' | 'emergencyContact' | 'photoUrl'>>
  ): Promise<UserProfile | null> {
    const existing = await this.getUserProfile(uid);
    if (!existing) return null;
    const updated: UserProfile = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await this.db.collection(COLLECTIONS.userProfiles).doc(uid).set(updated, { merge: true });
    return updated;
  }

  listDocuments(userId: string): Promise<MedicalDocument[]> {
    return this.listOwned<MedicalDocument>(COLLECTIONS.medicalDocuments, userId, 'uploadedAt', 'desc');
  }

  getDocument(userId: string, docId: string): Promise<MedicalDocument | null> {
    return this.getOwned<MedicalDocument>(COLLECTIONS.medicalDocuments, userId, docId);
  }

  async createDocument(doc: MedicalDocument): Promise<MedicalDocument> {
    await this.db.collection(COLLECTIONS.medicalDocuments).doc(doc.id).set(doc);
    return doc;
  }

  updateDocument(
    userId: string,
    docId: string,
    patch: Partial<MedicalDocument>
  ): Promise<MedicalDocument | null> {
    return this.updateOwned<MedicalDocument>(COLLECTIONS.medicalDocuments, userId, docId, {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  deleteDocument(userId: string, docId: string): Promise<boolean> {
    return this.deleteOwned(COLLECTIONS.medicalDocuments, userId, docId);
  }

  async getExtractedText(userId: string, documentId: string): Promise<ExtractedText | null> {
    const snap = await this.db
      .collection(COLLECTIONS.extractedTexts)
      .where('userId', '==', userId)
      .where('documentId', '==', documentId)
      .limit(1)
      .get();
    return snap.empty ? null : (snap.docs[0].data() as ExtractedText);
  }

  async listExtractedTexts(userId: string): Promise<ExtractedText[]> {
    const snap = await this.db
      .collection(COLLECTIONS.extractedTexts)
      .where('userId', '==', userId)
      .get();
    return snap.docs.map((d) => d.data() as ExtractedText);
  }

  async saveExtractedText(entry: ExtractedText): Promise<ExtractedText> {
    await this.db.collection(COLLECTIONS.extractedTexts).doc(entry.id).set(entry, { merge: true });
    return entry;
  }

  async deleteExtractedTextByDocument(userId: string, documentId: string): Promise<void> {
    const snap = await this.db
      .collection(COLLECTIONS.extractedTexts)
      .where('userId', '==', userId)
      .where('documentId', '==', documentId)
      .get();
    const batch = this.db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    if (!snap.empty) await batch.commit();
  }

  listHealthContexts(userId: string): Promise<HealthContextEntry[]> {
    return this.listOwned<HealthContextEntry>(COLLECTIONS.healthContexts, userId, 'updatedAt', 'desc');
  }

  getHealthContext(userId: string, entryId: string): Promise<HealthContextEntry | null> {
    return this.getOwned<HealthContextEntry>(COLLECTIONS.healthContexts, userId, entryId);
  }

  async createHealthContext(entry: HealthContextEntry): Promise<HealthContextEntry> {
    await this.db.collection(COLLECTIONS.healthContexts).doc(entry.id).set(entry);
    return entry;
  }

  updateHealthContext(
    userId: string,
    entryId: string,
    patch: Partial<HealthContextEntry>
  ): Promise<HealthContextEntry | null> {
    return this.updateOwned<HealthContextEntry>(COLLECTIONS.healthContexts, userId, entryId, {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  deleteHealthContext(userId: string, entryId: string): Promise<boolean> {
    return this.deleteOwned(COLLECTIONS.healthContexts, userId, entryId);
  }

  listConversations(userId: string): Promise<Conversation[]> {
    return this.listOwned<Conversation>(COLLECTIONS.conversations, userId, 'updatedAt', 'desc');
  }

  getConversation(userId: string, convId: string): Promise<Conversation | null> {
    return this.getOwned<Conversation>(COLLECTIONS.conversations, userId, convId);
  }

  async createConversation(conv: Conversation): Promise<Conversation> {
    await this.db.collection(COLLECTIONS.conversations).doc(conv.id).set(conv);
    return conv;
  }

  updateConversation(
    userId: string,
    convId: string,
    patch: Partial<Conversation>
  ): Promise<Conversation | null> {
    return this.updateOwned<Conversation>(COLLECTIONS.conversations, userId, convId, {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  async deleteConversation(userId: string, convId: string): Promise<boolean> {
    const owned = await this.deleteOwned(COLLECTIONS.conversations, userId, convId);
    if (!owned) return false;
    const msgSnap = await this.db
      .collection(COLLECTIONS.messages)
      .where('userId', '==', userId)
      .where('conversationId', '==', convId)
      .get();
    const batch = this.db.batch();
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    if (!msgSnap.empty) await batch.commit();
    return true;
  }

  async listMessages(userId: string, conversationId: string): Promise<ChatMessage[]> {
    const snap = await this.db
      .collection(COLLECTIONS.messages)
      .where('userId', '==', userId)
      .where('conversationId', '==', conversationId)
      .orderBy('createdAt', 'asc')
      .get();
    return snap.docs.map((d) => d.data() as ChatMessage);
  }

  async createMessage(msg: ChatMessage): Promise<ChatMessage> {
    await this.db.collection(COLLECTIONS.messages).doc(msg.id).set(msg);
    return msg;
  }

  listReminders(userId: string): Promise<Reminder[]> {
    return this.listOwned<Reminder>(COLLECTIONS.reminders, userId, 'dueAt', 'asc');
  }

  getReminder(userId: string, reminderId: string): Promise<Reminder | null> {
    return this.getOwned<Reminder>(COLLECTIONS.reminders, userId, reminderId);
  }

  async createReminder(reminder: Reminder): Promise<Reminder> {
    await this.db.collection(COLLECTIONS.reminders).doc(reminder.id).set(reminder);
    return reminder;
  }

  updateReminder(
    userId: string,
    reminderId: string,
    patch: Partial<Reminder>
  ): Promise<Reminder | null> {
    return this.updateOwned<Reminder>(COLLECTIONS.reminders, userId, reminderId, {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  deleteReminder(userId: string, reminderId: string): Promise<boolean> {
    return this.deleteOwned(COLLECTIONS.reminders, userId, reminderId);
  }

  listAgentActivities(userId: string, limit = 25): Promise<AgentActivity[]> {
    return this.listOwned<AgentActivity>(COLLECTIONS.agentActivities, userId, 'createdAt', 'desc', limit);
  }

  async createAgentActivity(activity: AgentActivity): Promise<AgentActivity> {
    await this.db.collection(COLLECTIONS.agentActivities).doc(activity.id).set(activity);
    return activity;
  }
}

interface LocalStoreSchema {
  localUsers: LocalAuthUser[];
  userProfiles: UserProfile[];
  medicalDocuments: MedicalDocument[];
  extractedTexts: ExtractedText[];
  healthContexts: HealthContextEntry[];
  conversations: Conversation[];
  messages: ChatMessage[];
  reminders: Reminder[];
  agentActivities: AgentActivity[];
}

const EMPTY_STORE: LocalStoreSchema = {
  localUsers: [],
  userProfiles: [],
  medicalDocuments: [],
  extractedTexts: [],
  healthContexts: [],
  conversations: [],
  messages: [],
  reminders: [],
  agentActivities: [],
};

export class LocalJsonRepository implements DatabaseRepository {
  private readonly filePath: string;

  constructor(dataDir: string = config.localDataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'meditrace-db.json');
    if (!fs.existsSync(this.filePath)) {
      this.writeStore(structuredClone(EMPTY_STORE));
    }
  }

  private readStore(): LocalStoreSchema {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalStoreSchema>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.localUsers) ||
        !Array.isArray(parsed.userProfiles)
      ) {
        throw new Error('Local data store does not contain the required root collections.');
      }
      return { ...structuredClone(EMPTY_STORE), ...parsed };
    } catch (err) {
      console.error('[LocalDataStore] Failed to read persistent data:', err);
      throw new Error('The local data store is unavailable or corrupted.');
    }
  }

  private writeStore(store: LocalStoreSchema): void {
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Preserve the original write error if temp-file cleanup also fails.
        }
      }
      throw err;
    }
  }

  // Local auth user credential helpers
  findLocalUserByEmail(email: string): LocalAuthUser | null {
    const normalized = email.trim().toLowerCase();
    return (
      this.readStore().localUsers.find((u) => u.email.toLowerCase() === normalized) || null
    );
  }

  saveLocalUser(user: LocalAuthUser): LocalAuthUser {
    const store = this.readStore();
    const idx = store.localUsers.findIndex((u) => u.uid === user.uid);
    if (idx >= 0) {
      store.localUsers[idx] = user;
    } else {
      store.localUsers.push(user);
    }
    this.writeStore(store);
    return user;
  }

  async getUserProfile(uid: string): Promise<UserProfile | null> {
    return this.readStore().userProfiles.find((p) => p.uid === uid) || null;
  }

  async upsertUserProfile(profile: UserProfile): Promise<UserProfile> {
    const store = this.readStore();
    const idx = store.userProfiles.findIndex((p) => p.uid === profile.uid);
    if (idx >= 0) {
      store.userProfiles[idx] = { ...store.userProfiles[idx], ...profile };
    } else {
      store.userProfiles.push(profile);
    }
    this.writeStore(store);
    return store.userProfiles.find((p) => p.uid === profile.uid)!;
  }

  async updateUserProfile(
    uid: string,
    patch: Partial<Pick<UserProfile, 'displayName' | 'dateOfBirth' | 'bloodType' | 'emergencyContact' | 'photoUrl'>>
  ): Promise<UserProfile | null> {
    const store = this.readStore();
    const idx = store.userProfiles.findIndex((p) => p.uid === uid);
    if (idx < 0) return null;
    store.userProfiles[idx] = {
      ...store.userProfiles[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.writeStore(store);
    return store.userProfiles[idx];
  }

  async listDocuments(userId: string): Promise<MedicalDocument[]> {
    return this.readStore()
      .medicalDocuments.filter((d) => d.userId === userId)
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  async getDocument(userId: string, docId: string): Promise<MedicalDocument | null> {
    return (
      this.readStore().medicalDocuments.find((d) => d.id === docId && d.userId === userId) || null
    );
  }

  async createDocument(doc: MedicalDocument): Promise<MedicalDocument> {
    const store = this.readStore();
    store.medicalDocuments.push(doc);
    this.writeStore(store);
    return doc;
  }

  async updateDocument(
    userId: string,
    docId: string,
    patch: Partial<MedicalDocument>
  ): Promise<MedicalDocument | null> {
    const store = this.readStore();
    const idx = store.medicalDocuments.findIndex((d) => d.id === docId && d.userId === userId);
    if (idx < 0) return null;
    store.medicalDocuments[idx] = {
      ...store.medicalDocuments[idx],
      ...patch,
      userId,
      updatedAt: new Date().toISOString(),
    };
    this.writeStore(store);
    return store.medicalDocuments[idx];
  }

  async deleteDocument(userId: string, docId: string): Promise<boolean> {
    const store = this.readStore();
    const before = store.medicalDocuments.length;
    store.medicalDocuments = store.medicalDocuments.filter(
      (d) => !(d.id === docId && d.userId === userId)
    );
    if (store.medicalDocuments.length === before) return false;
    this.writeStore(store);
    return true;
  }

  async getExtractedText(userId: string, documentId: string): Promise<ExtractedText | null> {
    return (
      this.readStore().extractedTexts.find(
        (t) => t.userId === userId && t.documentId === documentId
      ) || null
    );
  }

  async listExtractedTexts(userId: string): Promise<ExtractedText[]> {
    return this.readStore().extractedTexts.filter((t) => t.userId === userId);
  }

  async saveExtractedText(entry: ExtractedText): Promise<ExtractedText> {
    const store = this.readStore();
    const idx = store.extractedTexts.findIndex(
      (t) => t.documentId === entry.documentId && t.userId === entry.userId
    );
    if (idx >= 0) {
      store.extractedTexts[idx] = entry;
    } else {
      store.extractedTexts.push(entry);
    }
    this.writeStore(store);
    return entry;
  }

  async deleteExtractedTextByDocument(userId: string, documentId: string): Promise<void> {
    const store = this.readStore();
    store.extractedTexts = store.extractedTexts.filter(
      (t) => !(t.userId === userId && t.documentId === documentId)
    );
    this.writeStore(store);
  }

  async listHealthContexts(userId: string): Promise<HealthContextEntry[]> {
    return this.readStore()
      .healthContexts.filter((h) => h.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getHealthContext(userId: string, entryId: string): Promise<HealthContextEntry | null> {
    return (
      this.readStore().healthContexts.find((h) => h.id === entryId && h.userId === userId) || null
    );
  }

  async createHealthContext(entry: HealthContextEntry): Promise<HealthContextEntry> {
    const store = this.readStore();
    store.healthContexts.push(entry);
    this.writeStore(store);
    return entry;
  }

  async updateHealthContext(
    userId: string,
    entryId: string,
    patch: Partial<HealthContextEntry>
  ): Promise<HealthContextEntry | null> {
    const store = this.readStore();
    const idx = store.healthContexts.findIndex((h) => h.id === entryId && h.userId === userId);
    if (idx < 0) return null;
    store.healthContexts[idx] = {
      ...store.healthContexts[idx],
      ...patch,
      userId,
      updatedAt: new Date().toISOString(),
    };
    this.writeStore(store);
    return store.healthContexts[idx];
  }

  async deleteHealthContext(userId: string, entryId: string): Promise<boolean> {
    const store = this.readStore();
    const before = store.healthContexts.length;
    store.healthContexts = store.healthContexts.filter(
      (h) => !(h.id === entryId && h.userId === userId)
    );
    if (store.healthContexts.length === before) return false;
    this.writeStore(store);
    return true;
  }

  async listConversations(userId: string): Promise<Conversation[]> {
    return this.readStore()
      .conversations.filter((c) => c.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getConversation(userId: string, convId: string): Promise<Conversation | null> {
    return (
      this.readStore().conversations.find((c) => c.id === convId && c.userId === userId) || null
    );
  }

  async createConversation(conv: Conversation): Promise<Conversation> {
    const store = this.readStore();
    store.conversations.push(conv);
    this.writeStore(store);
    return conv;
  }

  async updateConversation(
    userId: string,
    convId: string,
    patch: Partial<Conversation>
  ): Promise<Conversation | null> {
    const store = this.readStore();
    const idx = store.conversations.findIndex((c) => c.id === convId && c.userId === userId);
    if (idx < 0) return null;
    store.conversations[idx] = {
      ...store.conversations[idx],
      ...patch,
      userId,
      updatedAt: new Date().toISOString(),
    };
    this.writeStore(store);
    return store.conversations[idx];
  }

  async deleteConversation(userId: string, convId: string): Promise<boolean> {
    const store = this.readStore();
    const before = store.conversations.length;
    store.conversations = store.conversations.filter(
      (c) => !(c.id === convId && c.userId === userId)
    );
    if (store.conversations.length === before) return false;
    store.messages = store.messages.filter(
      (m) => !(m.conversationId === convId && m.userId === userId)
    );
    this.writeStore(store);
    return true;
  }

  async listMessages(userId: string, conversationId: string): Promise<ChatMessage[]> {
    return this.readStore()
      .messages.filter((m) => m.userId === userId && m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createMessage(msg: ChatMessage): Promise<ChatMessage> {
    const store = this.readStore();
    store.messages.push(msg);
    this.writeStore(store);
    return msg;
  }

  async listReminders(userId: string): Promise<Reminder[]> {
    return this.readStore()
      .reminders.filter((r) => r.userId === userId)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  async getReminder(userId: string, reminderId: string): Promise<Reminder | null> {
    return (
      this.readStore().reminders.find((r) => r.id === reminderId && r.userId === userId) || null
    );
  }

  async createReminder(reminder: Reminder): Promise<Reminder> {
    const store = this.readStore();
    store.reminders.push(reminder);
    this.writeStore(store);
    return reminder;
  }

  async updateReminder(
    userId: string,
    reminderId: string,
    patch: Partial<Reminder>
  ): Promise<Reminder | null> {
    const store = this.readStore();
    const idx = store.reminders.findIndex((r) => r.id === reminderId && r.userId === userId);
    if (idx < 0) return null;
    store.reminders[idx] = {
      ...store.reminders[idx],
      ...patch,
      userId,
      updatedAt: new Date().toISOString(),
    };
    this.writeStore(store);
    return store.reminders[idx];
  }

  async deleteReminder(userId: string, reminderId: string): Promise<boolean> {
    const store = this.readStore();
    const before = store.reminders.length;
    store.reminders = store.reminders.filter(
      (r) => !(r.id === reminderId && r.userId === userId)
    );
    if (store.reminders.length === before) return false;
    this.writeStore(store);
    return true;
  }

  async listAgentActivities(userId: string, limit = 25): Promise<AgentActivity[]> {
    return this.readStore()
      .agentActivities.filter((a) => a.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async createAgentActivity(activity: AgentActivity): Promise<AgentActivity> {
    const store = this.readStore();
    store.agentActivities.push(activity);
    this.writeStore(store);
    return activity;
  }
}

let cachedRepo: DatabaseRepository | null = null;
let cachedLocalRepo: LocalJsonRepository | null = null;

export function getLocalRepository(dataDir?: string): LocalJsonRepository {
  if (!cachedLocalRepo || dataDir) {
    const repo = new LocalJsonRepository(dataDir || config.localDataDir);
    if (!dataDir) cachedLocalRepo = repo;
    return repo;
  }
  return cachedLocalRepo;
}

export function getDatabaseRepository(): DatabaseRepository {
  if (cachedRepo) return cachedRepo;
  if (initFirebaseAdmin()) {
    cachedRepo = new FirestoreRepository();
    return cachedRepo;
  }
  if (!config.allowLocalDevFallback) {
    throw new Error(
      'Firebase Admin is required in production. Set FIREBASE_PROJECT_ID and service account credentials.'
    );
  }
  cachedRepo = getLocalRepository();
  return cachedRepo;
}

export function resetDatabaseCacheForTests(): void {
  cachedRepo = null;
  cachedLocalRepo = null;
}
