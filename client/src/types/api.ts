export type DocumentCategory =
  | 'lab_report'
  | 'imaging'
  | 'prescription'
  | 'discharge_summary'
  | 'vaccination'
  | 'clinical_note'
  | 'other';

export type HealthContextCategory =
  | 'condition'
  | 'medication'
  | 'allergy'
  | 'vital'
  | 'lifestyle'
  | 'note';

export type ReminderType = 'appointment' | 'medication' | 'followup';
export type ReminderRecurrence = 'none' | 'daily' | 'weekly' | 'monthly';
export type ReminderStatus = 'pending' | 'completed';
export type AgentName = 'document' | 'health_context' | 'research' | 'reminder';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  authProvider: 'password' | 'google' | 'local-dev';
  dateOfBirth: string;
  bloodType: string;
  emergencyContact: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalDocument {
  id: string;
  userId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: DocumentCategory;
  storagePath: string;
  summary: string;
  keyFindings: string[];
  status: 'processing' | 'ready' | 'error';
  uploadedAt: string;
  updatedAt: string;
}

export interface ExtractedText {
  id: string;
  documentId: string;
  userId: string;
  rawText: string;
  extractionMethod: 'pdf-parse' | 'groq-vision' | 'hybrid';
  pageCount: number;
  extractedAt: string;
}

export interface HealthContextEntry {
  id: string;
  userId: string;
  category: HealthContextCategory;
  title: string;
  value: string;
  notes: string;
  authorizedForAi: boolean;
  recordedAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  lastMessagePreview: string;
  activeAgents: AgentName[];
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentContribution {
  agent: AgentName;
  label: string;
  summary: string;
  details: string;
  confidence: 'high' | 'medium' | 'informational';
  sources: string[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  routedAgents: AgentName[];
  agentBreakdown: AgentContribution[];
  citations: string[];
  createdAt: string;
}

export interface Reminder {
  id: string;
  userId: string;
  type: ReminderType;
  title: string;
  description: string;
  dueAt: string;
  recurrence: ReminderRecurrence;
  dosage: string;
  location: string;
  status: ReminderStatus;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentActivity {
  id: string;
  userId: string;
  conversationId: string;
  messageId: string;
  orchestratorIntent: string;
  agentsInvoked: AgentName[];
  summary: string;
  latencyMs: number;
  status: 'completed' | 'partial' | 'error';
  createdAt: string;
}

export interface AppCapabilities {
  firebaseAuthEnabled: boolean;
  firestoreEnabled: boolean;
  firebaseStorageEnabled: boolean;
  groqEnabled: boolean;
  localDevMode: boolean;
  reasoningModel: string;
  visionModel: string;
  transcriptionModel: string;
  missingServices: string[];
}

export interface DashboardPayload {
  stats: {
    documentCount: number;
    healthContextCount: number;
    upcomingReminderCount: number;
    conversationCount: number;
  };
  recentRecords: MedicalDocument[];
  upcomingReminders: Reminder[];
  recentConversations: Conversation[];
  recentAgentActivity: AgentActivity[];
  capabilities: AppCapabilities;
}
