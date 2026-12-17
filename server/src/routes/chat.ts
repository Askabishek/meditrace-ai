import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository } from '../services/database.js';
import { orchestrateUserMessage } from '../services/agents/orchestrator.js';
import {
  isGroqConfigured,
  transcribeVoice,
} from '../services/agents/groqClient.js';
import type { ChatMessage, Conversation } from '../types/domain.js';

export const chatRouter = Router();
chatRouter.use(requireAuth);

const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set([
      'audio/webm',
      'audio/ogg',
      'audio/mpeg',
      'audio/mp4',
      'audio/wav',
      'audio/x-wav',
    ]);
    if (!allowed.has(file.mimetype)) {
      const err = new Error('Unsupported voice format.') as Error & { status?: number };
      err.status = 400;
      cb(err);
      return;
    }
    cb(null, true);
  },
});

const createConvSchema = z.object({
  title: z.string().min(1).max(120).optional(),
});

const sendMessageSchema = z.object({
  content: z.string().min(1, 'Message cannot be empty').max(4000),
});

chatRouter.post('/voice/transcriptions', voiceUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please record a voice message.' });
    return;
  }
  if (!isGroqConfigured()) {
    res.status(503).json({ error: 'Voice transcription is not configured on the server.' });
    return;
  }

  try {
    const text = await transcribeVoice({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      fileName: req.file.originalname || 'voice.webm',
    });
    if (!text) {
      res.status(422).json({ error: 'No speech could be transcribed.' });
      return;
    }
    res.json({ text });
  } catch (err) {
    console.error('[Chat] Groq voice transcription failed:', err);
    res.status(502).json({ error: 'Voice transcription is temporarily unavailable.' });
  }
});

chatRouter.get('/conversations', async (req, res) => {
  const conversations = await getDatabaseRepository().listConversations(req.user!.uid);
  res.json({ conversations });
});

chatRouter.post('/conversations', async (req, res) => {
  const parsed = createConvSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversation title.' });
    return;
  }

  const now = new Date().toISOString();
  const conv: Conversation = {
    id: crypto.randomUUID(),
    userId: req.user!.uid,
    title: parsed.data.title?.trim() || 'New Health Consultation',
    lastMessagePreview: '',
    activeAgents: [],
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const created = await getDatabaseRepository().createConversation(conv);
  res.status(201).json({ conversation: created });
});

chatRouter.get('/conversations/:id/messages', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const conv = await db.getConversation(userId, req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = await db.listMessages(userId, conv.id);
  res.json({ conversation: conv, messages });
});

chatRouter.post('/conversations/:id/messages', async (req, res) => {
  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message' });
    return;
  }

  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const conv = await db.getConversation(userId, req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const history = await db.listMessages(userId, conv.id);
  const now = new Date().toISOString();
  const userMsg: ChatMessage = {
    id: crypto.randomUUID(),
    conversationId: conv.id,
    userId,
    role: 'user',
    content: parsed.data.content.trim(),
    routedAgents: [],
    agentBreakdown: [],
    citations: [],
    createdAt: now,
  };
  await db.createMessage(userMsg);

  let result;
  try {
    result = await orchestrateUserMessage({
      userId,
      conversationId: conv.id,
      userMessageId: userMsg.id,
      message: userMsg.content,
      history,
      db,
    });
  } catch (err) {
    console.error('[Chat] Orchestration failed:', err);
    const now = new Date().toISOString();
    const failedActivity = {
      id: crypto.randomUUID(),
      userId,
      conversationId: conv.id,
      messageId: userMsg.id,
      orchestratorIntent: 'Orchestration failed',
      agentsInvoked: [],
      summary: 'The request failed before specialized agents completed.',
      latencyMs: 0,
      status: 'error' as const,
      createdAt: now,
    };
    try {
      await db.createAgentActivity(failedActivity);
    } catch (activityErr) {
      console.error('[Chat] Failed to persist orchestration failure activity:', activityErr);
    }
    result = {
      reply:
        'I could not complete the multi-agent analysis because a backend service failed. Your message was saved; please try again shortly.',
      routedAgents: [],
      agentBreakdown: [],
      citations: [],
      createdReminders: [],
      updatedReminders: [],
      activity: failedActivity,
    };
  }

  const assistantMsg: ChatMessage = {
    id: crypto.randomUUID(),
    conversationId: conv.id,
    userId,
    role: 'assistant',
    content: result.reply,
    routedAgents: result.routedAgents,
    agentBreakdown: result.agentBreakdown,
    citations: result.citations,
    createdAt: new Date().toISOString(),
  };
  await db.createMessage(assistantMsg);

  const shouldRetitle =
    conv.messageCount === 0 || conv.title === 'New Health Consultation';
  const nextTitle = shouldRetitle
    ? userMsg.content.slice(0, 56) + (userMsg.content.length > 56 ? '...' : '')
    : conv.title;

  const updatedAgents = Array.from(new Set([...conv.activeAgents, ...result.routedAgents]));
  const updatedConv = await db.updateConversation(userId, conv.id, {
    title: nextTitle,
    lastMessagePreview: result.reply.slice(0, 120),
    activeAgents: updatedAgents,
    messageCount: conv.messageCount + 2,
  });

  res.status(201).json({
    conversation: updatedConv,
    userMessage: userMsg,
    assistantMessage: assistantMsg,
    createdReminders: result.createdReminders,
    updatedReminders: result.updatedReminders,
    activity: result.activity,
  });
});

chatRouter.delete('/conversations/:id', async (req, res) => {
  const deleted = await getDatabaseRepository().deleteConversation(req.user!.uid, req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ deleted: true, id: req.params.id });
});

chatRouter.get('/agent-activity', async (req, res) => {
  const activities = await getDatabaseRepository().listAgentActivities(req.user!.uid, 30);
  res.json({ activities });
});
