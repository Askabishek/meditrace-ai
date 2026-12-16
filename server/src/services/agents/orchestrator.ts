import crypto from 'node:crypto';
import type {
  AgentActivity,
  AgentContribution,
  AgentName,
  ChatMessage,
  HealthContextEntry,
  MedicalDocument,
  Reminder,
  ReminderRecurrence,
  ReminderType,
  UserProfile,
} from '../../types/domain.js';
import type { DatabaseRepository } from '../database.js';
import {
  generateGeminiJson,
  generateGeminiText,
  isGeminiConfigured,
} from './geminiClient.js';

interface OrchestratorPlan {
  intentSummary: string;
  agents: AgentName[];
  documentKeywords: string[];
  researchTopic: string;
  reminderOperation: {
    shouldCreate: boolean;
    shouldComplete: boolean;
    title: string;
    type: ReminderType;
    dueAtIso: string;
    recurrence: ReminderRecurrence;
    dosage: string;
    location: string;
    description: string;
  } | null;
}

export interface OrchestratorResult {
  reply: string;
  routedAgents: AgentName[];
  agentBreakdown: AgentContribution[];
  citations: string[];
  createdReminders: Reminder[];
  updatedReminders: Reminder[];
  activity: AgentActivity;
}

const AGENT_LABELS: Record<AgentName, string> = {
  document: 'Document Agent',
  health_context: 'Health Context Agent',
  research: 'Research Agent',
  reminder: 'Reminder Agent',
};

function classifyDeterministically(message: string): OrchestratorPlan {
  const lower = message.toLowerCase();
  const agents = new Set<AgentName>();

  const docPatterns =
    /(report|document|pdf|lab|panel|test|result|x-ray|xray|mri|scan|prescription|summary|upload|cholesterol|ldl|hdl|a1c|hba1c|glucose|cbc|creatinine|tsh|value|finding)/;
  const contextPatterns =
    /(my health|my profile|my context|allerg|medication|meds|condition|history|blood type|weight|blood pressure|vital|taking|what do i take|personal)/;
  const researchPatterns =
    /(what is|explain|why|how does|meaning|mean|interact|side effect|risk|normal range|evidence|uncertain|research|cause|symptom|difference between)/;
  const reminderPatterns =
    /(remind|reminder|schedule|appointment|pill|dose|refill|tomorrow|next week|every day|daily|weekly|calendar|follow-up|follow up|mark .* done|complete reminder)/;

  if (docPatterns.test(lower)) agents.add('document');
  if (contextPatterns.test(lower)) agents.add('health_context');
  if (researchPatterns.test(lower)) agents.add('research');
  if (reminderPatterns.test(lower)) agents.add('reminder');

  // If user asks a general question about their health or records without specific keywords, include document + health_context + research
  if (agents.size === 0) {
    agents.add('document');
    agents.add('health_context');
    agents.add('research');
  }

  const shouldCreateReminder =
    /(remind me|create a reminder|add a reminder|set a reminder|schedule|set an appointment|remember to take)/.test(
      lower
    );
  const shouldCompleteReminder = /(mark .* complete|mark .* done|completed my)/.test(lower);

  let reminderOperation: OrchestratorPlan['reminderOperation'] = null;
  if (shouldCreateReminder || shouldCompleteReminder) {
    const type: ReminderType = /(pill|medication|med|dose|tablet|capsule|mg|take )/.test(lower)
      ? 'medication'
      : /(follow-up|follow up|retest|lab)/.test(lower)
        ? 'followup'
        : 'appointment';

    const recurrence: ReminderRecurrence = /daily|every day/.test(lower)
      ? 'daily'
      : /weekly|every week/.test(lower)
        ? 'weekly'
        : /monthly|every month/.test(lower)
          ? 'monthly'
          : 'none';

    const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (/next week/.test(lower)) {
      dueDate.setTime(Date.now() + 7 * 24 * 60 * 60 * 1000);
    } else if (/in 3 months|three months/.test(lower)) {
      dueDate.setMonth(dueDate.getMonth() + 3);
    } else if (/tonight|today/.test(lower)) {
      dueDate.setTime(Date.now() + 2 * 60 * 60 * 1000);
    }
    dueDate.setMinutes(0, 0, 0);

    const cleanedTitle = message
      .replace(/^(please\s+)?(can you\s+)?(remind me to|set a reminder to|create a reminder for|add a reminder for|schedule)\s+/i, '')
      .trim()
      .slice(0, 90);

    reminderOperation = {
      shouldCreate: shouldCreateReminder,
      shouldComplete: shouldCompleteReminder,
      title: cleanedTitle || (type === 'medication' ? 'Medication Dose' : 'Healthcare Appointment'),
      type,
      dueAtIso: dueDate.toISOString(),
      recurrence,
      dosage: '',
      location: '',
      description: `Created by Reminder Agent from chat request: "${message.slice(0, 140)}"`,
    };
  }

  const words = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);

  return {
    intentSummary: `Routed to ${Array.from(agents).map((a) => AGENT_LABELS[a]).join(', ')}`,
    agents: Array.from(agents),
    documentKeywords: words.slice(0, 8),
    researchTopic: message,
    reminderOperation,
  };
}

async function planWithGemini(message: string, history: ChatMessage[]): Promise<OrchestratorPlan> {
  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`)
    .join('\n');

  const nowIso = new Date().toISOString();
  const systemInstruction = `You are the Central Agent Orchestrator for MediTrace AI.
Current UTC timestamp: ${nowIso}.
Classify the user's message and select ONE OR MORE specialized agents needed to answer completely:
- "document": Questions about uploaded PDFs, lab reports, imaging, prescriptions, findings, or document summaries.
- "health_context": Questions referencing the user's saved personal health context (conditions, allergies, current medications, vitals, blood type).
- "research": Explanations of medical concepts, biomarkers, drug interactions, or distinguishing established clinical consensus vs uncertainty.
- "reminder": Creating, listing, updating, or completing medication or appointment reminders.

Return ONLY valid JSON:
{
  "intentSummary": "short 1-sentence routing rationale",
  "agents": ["document" | "health_context" | "research" | "reminder"],
  "documentKeywords": ["up to 6 relevant medical terms from query"],
  "researchTopic": "core health concept to explain if research agent is selected, else empty string",
  "reminderOperation": {
    "shouldCreate": boolean,
    "shouldComplete": boolean,
    "title": "concise reminder title",
    "type": "appointment | medication | followup",
    "dueAtIso": "ISO 8601 timestamp in the future relative to current time",
    "recurrence": "none | daily | weekly | monthly",
    "dosage": "dosage string if medication else empty",
    "location": "clinic/location if appointment else empty",
    "description": "brief note"
  } // or null if no reminder creation/completion requested
}`;

  const raw = await generateGeminiJson<Partial<OrchestratorPlan>>({
    systemInstruction,
    prompt: `Recent chat history:\n${recentHistory || '(new conversation)'}\n\nLatest user message:\n${message}`,
    temperature: 0.1,
  });

  const validAgents = new Set<AgentName>(['document', 'health_context', 'research', 'reminder']);
  const selected = Array.isArray(raw.agents)
    ? raw.agents.filter((a): a is AgentName => validAgents.has(a))
    : [];

  if (selected.length === 0) {
    selected.push('document', 'health_context', 'research');
  }

  let reminderOperation = raw.reminderOperation || null;
  if (reminderOperation) {
    const dueAt = new Date(reminderOperation.dueAtIso);
    const validType = ['appointment', 'medication', 'followup'].includes(reminderOperation.type);
    const validRecurrence = ['none', 'daily', 'weekly', 'monthly'].includes(
      reminderOperation.recurrence
    );
    if (
      Number.isNaN(dueAt.getTime()) ||
      dueAt.getTime() < Date.now() ||
      !validType ||
      !validRecurrence
    ) {
      reminderOperation = null;
    } else {
      reminderOperation = {
        ...reminderOperation,
        title: (reminderOperation.title || 'Healthcare Reminder').slice(0, 160),
        description: (reminderOperation.description || '').slice(0, 1000),
        dosage: (reminderOperation.dosage || '').slice(0, 120),
        location: (reminderOperation.location || '').slice(0, 200),
        dueAtIso: dueAt.toISOString(),
      };
    }
  }

  return {
    intentSummary: raw.intentSummary || `Routed to ${selected.join(', ')}`,
    agents: Array.from(new Set(selected)),
    documentKeywords: Array.isArray(raw.documentKeywords) ? raw.documentKeywords : [],
    researchTopic: raw.researchTopic || message,
    reminderOperation,
  };
}

async function runDocumentAgent(params: {
  query: string;
  keywords: string[];
  documents: MedicalDocument[];
  extractedMap: Map<string, string>;
}): Promise<AgentContribution> {
  if (params.documents.length === 0) {
    return {
      agent: 'document',
      label: AGENT_LABELS.document,
      summary: 'No uploaded medical documents found in your vault yet.',
      details:
        'You have not uploaded any PDFs or medical images yet. Upload a lab report, prescription, or clinical note in Medical Records so I can analyze it.',
      confidence: 'informational',
      sources: [],
    };
  }

  // Score documents by keyword match + recency
  const scored = params.documents.map((doc, idx) => {
    const rawText = params.extractedMap.get(doc.id) || '';
    const haystack = `${doc.fileName} ${doc.category} ${doc.summary} ${doc.keyFindings.join(' ')} ${rawText}`.toLowerCase();
    const hits = params.keywords.reduce((acc, kw) => (haystack.includes(kw) ? acc + 1 : acc), 0);
    return { doc, rawText, score: hits * 10 - idx };
  });
  scored.sort((a, b) => b.score - a.score);

  const topDocs = scored.slice(0, 3);
  const sources = topDocs.map((d) => `${d.doc.fileName} (${d.doc.category})`);

  if (isGeminiConfigured()) {
    const contextText = topDocs
      .map(
        ({ doc, rawText }) =>
          `--- Document: ${doc.fileName} | Category: ${doc.category} | Uploaded: ${doc.uploadedAt} ---\nSummary: ${doc.summary}\nKey Findings: ${doc.keyFindings.join('; ')}\nExtracted Text Excerpt:\n${rawText.slice(0, 4500)}`
      )
      .join('\n\n');

    const details = await generateGeminiText({
      systemInstruction: `You are the Document Agent of MediTrace AI.
Answer ONLY using facts explicitly present in the user's uploaded medical documents below.
Always cite the exact document file name when referencing a finding or measurement.
If the documents do not contain the requested value, state clearly that it was not found in the uploaded records. Do not diagnose.`,
      prompt: `User question: ${params.query}\n\nUploaded documents:\n${contextText}`,
      temperature: 0.2,
    });

    return {
      agent: 'document',
      label: AGENT_LABELS.document,
      summary: `Reviewed ${topDocs.length} medical record(s): ${topDocs.map((d) => d.doc.fileName).join(', ')}`,
      details,
      confidence: 'high',
      sources,
    };
  }

  // Local Dev Mode grounded extraction
  const matchingLines: string[] = [];
  for (const { doc, rawText } of topDocs) {
    const snippetLines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const matched = snippetLines.filter((line) =>
      params.keywords.some((kw) => line.toLowerCase().includes(kw))
    );
    const chosen = (matched.length > 0 ? matched : snippetLines).slice(0, 4);
    matchingLines.push(
      `• **${doc.fileName}** (${doc.category.replace('_', ' ')}): ${doc.summary}${
        chosen.length > 0 ? `\n  Relevant lines: ${chosen.join(' | ')}` : ''
      }`
    );
  }

  return {
    agent: 'document',
    label: AGENT_LABELS.document,
    summary: `Checked ${topDocs.length} document(s) in your private vault.`,
    details: matchingLines.join('\n'),
    confidence: 'medium',
    sources,
  };
}

async function runHealthContextAgent(params: {
  query: string;
  profile: UserProfile | null;
  entries: HealthContextEntry[];
}): Promise<AgentContribution> {
  const authorized = params.entries.filter((e) => e.authorizedForAi);
  const restrictedCount = params.entries.length - authorized.length;

  const profileBits: string[] = [];
  if (params.profile?.bloodType) profileBits.push(`Blood Type: ${params.profile.bloodType}`);
  if (params.profile?.dateOfBirth) profileBits.push(`DOB: ${params.profile.dateOfBirth}`);

  if (authorized.length === 0 && profileBits.length === 0) {
    return {
      agent: 'health_context',
      label: AGENT_LABELS.health_context,
      summary:
        restrictedCount > 0
          ? `0 AI-authorized context items (${restrictedCount} kept private by your settings).`
          : 'No personal health context entries saved yet.',
      details:
        restrictedCount > 0
          ? `You have ${restrictedCount} health context entries marked as hidden from AI. You can toggle AI authorization on the Health Context page.`
          : 'No personal conditions, medications, allergies, or vitals have been saved in Health Context yet.',
      confidence: 'informational',
      sources: [],
    };
  }

  const sources = authorized.map((e) => `${e.title} (${e.category})`);
  const formattedEntries = authorized
    .map((e) => `- [${e.category.toUpperCase()}] ${e.title}: ${e.value}${e.notes ? ` (${e.notes})` : ''}`)
    .join('\n');

  if (isGeminiConfigured()) {
    const details = await generateGeminiText({
      systemInstruction: `You are the Health Context Agent of MediTrace AI.
Summarize ONLY the user-authorized personal health context below that is relevant to the user's question.
Respect user privacy boundaries: never reference unauthorized entries.`,
      prompt: `User question: ${params.query}\n\nProfile: ${profileBits.join(', ') || 'None'}\nAuthorized Health Context:\n${formattedEntries || 'None'}`,
      temperature: 0.2,
    });

    return {
      agent: 'health_context',
      label: AGENT_LABELS.health_context,
      summary: `Retrieved ${authorized.length} AI-authorized health context item(s).`,
      details,
      confidence: 'high',
      sources,
    };
  }

  return {
    agent: 'health_context',
    label: AGENT_LABELS.health_context,
    summary: `Retrieved ${authorized.length} AI-authorized context item(s)${
      restrictedCount > 0 ? ` (${restrictedCount} private)` : ''
    }.`,
    details: `${profileBits.length > 0 ? `Profile: ${profileBits.join(' | ')}\n` : ''}${formattedEntries}`,
    confidence: 'high',
    sources,
  };
}

async function runResearchAgent(params: {
  query: string;
  topic: string;
}): Promise<AgentContribution> {
  if (isGeminiConfigured()) {
    const details = await generateGeminiText({
      systemInstruction: `You are the Research Agent of MediTrace AI.
Provide clear, evidence-based health education in plain language.
CRITICAL RULES:
1. Explicitly separate what is **Established Medical Knowledge** from **Uncertainty & Individual Variation**.
2. Never claim to diagnose a condition or prescribe treatment.
3. Recommend discussing personal results and treatment decisions with a licensed clinician.`,
      prompt: `Explain the following health topic clearly for a patient:\n${params.topic}\n\nFull user question: ${params.query}`,
      temperature: 0.3,
    });

    return {
      agent: 'research',
      label: AGENT_LABELS.research,
      summary: 'Provided evidence-based explanation distinguishing established consensus from uncertainty.',
      details,
      confidence: 'informational',
      sources: ['General Clinical Knowledge (Non-Diagnostic)'],
    };
  }

  const lower = params.query.toLowerCase();
  let topicNote =
    'Medical measurements and symptoms should always be interpreted alongside your full clinical history, lab reference ranges, and physical exam.';
  if (/ldl|cholesterol|lipid/.test(lower)) {
    topicNote =
      'LDL ("bad") cholesterol transports cholesterol particles in blood; elevated levels over time are associated with higher cardiovascular risk.';
  } else if (/a1c|hba1c|glucose|diabetes/.test(lower)) {
    topicNote =
      'HbA1c reflects average blood glucose over roughly 2–3 months, whereas a fasting glucose test captures a single point in time.';
  } else if (/blood pressure|hypertension|bp/.test(lower)) {
    topicNote =
      'Blood pressure fluctuates naturally throughout the day; sustained elevated readings across multiple visits are evaluated clinically rather than a single isolated reading.';
  }

  return {
    agent: 'research',
    label: AGENT_LABELS.research,
    summary: 'Separated established clinical context from individual uncertainty (Local Dev Mode).',
    details: `**Established Information:** ${topicNote}\n**Uncertainty & Individual Variation:** Optimal targets, medication interactions, and next steps vary significantly by age, baseline health, and clinician guidelines. Always review decisions with your healthcare provider. *(Connect GEMINI_API_KEY for full AI-synthesized clinical research explanations.)*`,
    confidence: 'informational',
    sources: ['Clinical Education Reference (Local Mode)'],
  };
}

async function runReminderAgent(params: {
  userId: string;
  query: string;
  operation: OrchestratorPlan['reminderOperation'];
  db: DatabaseRepository;
}): Promise<{
  contribution: AgentContribution;
  createdReminders: Reminder[];
  updatedReminders: Reminder[];
}> {
  const existing = await params.db.listReminders(params.userId);
  const createdReminders: Reminder[] = [];
  const updatedReminders: Reminder[] = [];
  const now = new Date().toISOString();

  if (params.operation?.shouldCreate) {
    const parsedDueAt = new Date(params.operation.dueAtIso);
    const dueAt =
      !params.operation.dueAtIso ||
      Number.isNaN(parsedDueAt.getTime()) ||
      parsedDueAt.getTime() < Date.now()
        ? new Date(Date.now() + 86400000).toISOString()
        : parsedDueAt.toISOString();
    const newReminder: Reminder = {
      id: crypto.randomUUID(),
      userId: params.userId,
      type: params.operation.type || 'appointment',
      title: params.operation.title || 'Healthcare Reminder',
      description: params.operation.description || '',
      dueAt,
      recurrence: params.operation.recurrence || 'none',
      dosage: params.operation.dosage || '',
      location: params.operation.location || '',
      status: 'pending',
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await params.db.createReminder(newReminder);
    createdReminders.push(newReminder);
  }

  if (params.operation?.shouldComplete) {
    const pending = existing.filter((r) => r.status === 'pending');
    const queryLower = params.query.toLowerCase();
    const match =
      pending.find(
        (r) =>
          r.title.length >= 3 &&
          (queryLower.includes(r.title.toLowerCase()) ||
            r.title.toLowerCase().includes(queryLower))
      );
    if (match) {
      const updated = await params.db.updateReminder(params.userId, match.id, {
        status: 'completed',
        completedAt: now,
      });
      if (updated) updatedReminders.push(updated);
    }
  }

  const pendingList = (await params.db.listReminders(params.userId)).filter(
    (r) => r.status === 'pending'
  );

  const actionLines: string[] = [];
  if (createdReminders.length > 0) {
    for (const r of createdReminders) {
      actionLines.push(
        `Created ${r.type} reminder: **${r.title}** (Due: ${new Date(r.dueAt).toLocaleString()}, Recurrence: ${r.recurrence}).`
      );
    }
  }
  if (updatedReminders.length > 0) {
    for (const r of updatedReminders) {
      actionLines.push(`Marked reminder **${r.title}** as completed.`);
    }
  }
  if (actionLines.length === 0) {
    if (pendingList.length === 0) {
      actionLines.push('You currently have no pending reminders.');
    } else {
      actionLines.push(
        `You have ${pendingList.length} upcoming reminder(s): ` +
          pendingList
            .slice(0, 4)
            .map((r) => `${r.title} (${new Date(r.dueAt).toLocaleDateString()})`)
            .join('; ')
      );
    }
  }

  return {
    contribution: {
      agent: 'reminder',
      label: AGENT_LABELS.reminder,
      summary:
        createdReminders.length > 0
          ? `Created ${createdReminders.length} new reminder(s).`
          : updatedReminders.length > 0
            ? `Updated ${updatedReminders.length} reminder(s).`
            : `Checked ${pendingList.length} active reminder(s).`,
      details: actionLines.join('\n'),
      confidence: 'high',
      sources: pendingList.slice(0, 4).map((r) => `Reminder: ${r.title}`),
    },
    createdReminders,
    updatedReminders,
  };
}

export async function orchestrateUserMessage(params: {
  userId: string;
  conversationId: string;
  userMessageId: string;
  message: string;
  history: ChatMessage[];
  db: DatabaseRepository;
}): Promise<OrchestratorResult> {
  const startedAt = Date.now();

  let plan: OrchestratorPlan;
  if (isGeminiConfigured()) {
    try {
      plan = await planWithGemini(params.message, params.history);
    } catch (err) {
      console.warn('[Orchestrator] Gemini planning failed, falling back:', err);
      plan = classifyDeterministically(params.message);
    }
  } else {
    plan = classifyDeterministically(params.message);
  }

  const [documents, extractedTexts, profile, healthContexts] = await Promise.all([
    plan.agents.includes('document') ? params.db.listDocuments(params.userId) : Promise.resolve([]),
    plan.agents.includes('document') ? params.db.listExtractedTexts(params.userId) : Promise.resolve([]),
    plan.agents.includes('health_context')
      ? params.db.getUserProfile(params.userId)
      : Promise.resolve(null),
    plan.agents.includes('health_context')
      ? params.db.listHealthContexts(params.userId)
      : Promise.resolve([]),
  ]);

  const extractedMap = new Map<string, string>();
  for (const t of extractedTexts) {
    extractedMap.set(t.documentId, t.rawText);
  }

  const breakdown: AgentContribution[] = [];
  let createdReminders: Reminder[] = [];
  let updatedReminders: Reminder[] = [];

  const tasks: Array<Promise<void>> = [];

  if (plan.agents.includes('document')) {
    tasks.push(
      runDocumentAgent({
        query: params.message,
        keywords: plan.documentKeywords,
        documents,
        extractedMap,
      }).then((c) => {
        breakdown.push(c);
      })
    );
  }

  if (plan.agents.includes('health_context')) {
    tasks.push(
      runHealthContextAgent({
        query: params.message,
        profile,
        entries: healthContexts,
      }).then((c) => {
        breakdown.push(c);
      })
    );
  }

  if (plan.agents.includes('research')) {
    tasks.push(
      runResearchAgent({
        query: params.message,
        topic: plan.researchTopic || params.message,
      }).then((c) => {
        breakdown.push(c);
      })
    );
  }

  if (plan.agents.includes('reminder')) {
    tasks.push(
      runReminderAgent({
        userId: params.userId,
        query: params.message,
        operation: plan.reminderOperation,
        db: params.db,
      }).then((res) => {
        breakdown.push(res.contribution);
        createdReminders = res.createdReminders;
        updatedReminders = res.updatedReminders;
      })
    );
  }

  await Promise.all(tasks);

  // Preserve deterministic agent order
  const orderedBreakdown = plan.agents
    .map((name) => breakdown.find((b) => b.agent === name))
    .filter((b): b is AgentContribution => Boolean(b));

  const citations = Array.from(
    new Set(orderedBreakdown.flatMap((b) => b.sources))
  );

  let reply = '';
  if (isGeminiConfigured()) {
    try {
      const agentOutputs = orderedBreakdown
        .map((b) => `### ${b.label}\nSummary: ${b.summary}\nDetails:\n${b.details}`)
        .join('\n\n');

      reply = await generateGeminiText({
        systemInstruction: `You are MediTrace AI, a personal medical intelligence assistant.
Synthesize the specialized agent outputs below into ONE clear, cohesive, empathetic response.
Rules:
- Ground every claim about the user's records or health context strictly in the agent outputs.
- Clearly distinguish established medical knowledge from uncertainty.
- Confirm any reminders that were created or updated.
- Never claim to diagnose or replace professional medical care; include a brief reminder to consult a healthcare professional when interpreting medical findings.`,
        prompt: `User question: ${params.message}\n\nSpecialized Agent Outputs:\n${agentOutputs}`,
        temperature: 0.3,
      });
    } catch (err) {
      console.warn('[Orchestrator] Gemini synthesis failed, using structured merge:', err);
    }
  }

  if (!reply) {
    reply =
      orderedBreakdown
        .map((b) => `**${b.label}**\n${b.details}`)
        .join('\n\n') +
      '\n\n_Note: MediTrace AI provides informational organization and educational support, not a medical diagnosis. Please consult a qualified healthcare professional for medical advice._';
  }

  const latencyMs = Date.now() - startedAt;
  const activity: AgentActivity = {
    id: crypto.randomUUID(),
    userId: params.userId,
    conversationId: params.conversationId,
    messageId: params.userMessageId,
    orchestratorIntent: plan.intentSummary,
    agentsInvoked: plan.agents,
    summary: orderedBreakdown.map((b) => `${b.label}: ${b.summary}`).join(' | '),
    latencyMs,
    status: 'completed',
    createdAt: new Date().toISOString(),
  };

  await params.db.createAgentActivity(activity);

  return {
    reply,
    routedAgents: plan.agents,
    agentBreakdown: orderedBreakdown,
    citations,
    createdReminders,
    updatedReminders,
    activity,
  };
}
