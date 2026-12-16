import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from './app.js';
import { config } from './config/env.js';
import { resetDatabaseCacheForTests } from './services/database.js';
import { resetStorageCacheForTests } from './services/storage.js';

function buildMinimalSyntheticPdf(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamContent = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'ascii')} >> stream\n${streamContent}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

describe('MediTrace AI End-to-End API Workflows', () => {
  let tmpDir: string;
  let app: ReturnType<typeof createApp>;
  let authToken = '';
  let secondUserToken = '';
  let uploadedDocId = '';
  let conversationId = '';
  let reminderId = '';

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meditrace-test-'));
    config.localDataDir = tmpDir;
    config.allowLocalDevFallback = true;
    resetDatabaseCacheForTests();
    resetStorageCacheForTests();
    app = createApp();
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app).get('/api/dashboard');
    expect(res.status).toBe(401);
  });

  it('registers, logs in, and persists user profile', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      email: 'alex.synthetic@example.com',
      password: 'Password123!',
      displayName: 'Alex Synthetic',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();
    expect(reg.body.profile.email).toBe('alex.synthetic@example.com');

    const login = await request(app).post('/api/auth/login').send({
      email: 'alex.synthetic@example.com',
      password: 'Password123!',
    });
    expect(login.status).toBe(200);
    authToken = login.body.token;

    // Register a second user to verify strict user isolation
    const reg2 = await request(app).post('/api/auth/register').send({
      email: 'other.synthetic@example.com',
      password: 'Password123!',
      displayName: 'Other User',
    });
    expect(reg2.status).toBe(201);
    secondUserToken = reg2.body.token;
  });

  it('validates and uploads a synthetic medical PDF, extracts text, and enforces user ownership', async () => {
    // Reject invalid spoofed PDF
    const badRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${authToken}`)
      .attach('file', Buffer.from('not a pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(badRes.status).toBe(400);

    // Upload real synthetic PDF
    const pdfBuf = buildMinimalSyntheticPdf(
      'SYNTHETIC LAB REPORT - Patient: Alex Synthetic - LDL Cholesterol 142 mg/dL - HbA1c 5.6%'
    );
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${authToken}`)
      .field('category', 'auto')
      .attach('file', pdfBuf, {
        filename: 'synthetic-lipid-panel.pdf',
        contentType: 'application/pdf',
      });

    expect(uploadRes.status).toBe(201);
    uploadedDocId = uploadRes.body.document.id;
    expect(uploadRes.body.document.category).toBe('lab_report');
    expect(uploadRes.body.extractedText.rawText).toContain('LDL Cholesterol 142 mg/dL');

    // Cross-user access must fail with 404
    const crossUserRes = await request(app)
      .get(`/api/documents/${uploadedDocId}`)
      .set('Authorization', `Bearer ${secondUserToken}`);
    expect(crossUserRes.status).toBe(404);

    // Owner file retrieval succeeds
    const fileRes = await request(app)
      .get(`/api/documents/${uploadedDocId}/file`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['content-type']).toContain('application/pdf');
  });

  it('creates, updates, and enforces AI authorization on personal health context', async () => {
    const createRes = await request(app)
      .post('/api/health-context')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        category: 'medication',
        title: 'Atorvastatin',
        value: '10 mg nightly',
        notes: 'Synthetic test medication entry',
        authorizedForAi: true,
      });
    expect(createRes.status).toBe(201);
    const entryId = createRes.body.entry.id;

    const privateRes = await request(app)
      .post('/api/health-context')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        category: 'note',
        title: 'Private Journal Note',
        value: 'Should remain hidden from AI',
        authorizedForAi: false,
      });
    expect(privateRes.status).toBe(201);

    const listRes = await request(app)
      .get('/api/health-context')
      .set('Authorization', `Bearer ${authToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.entries).toHaveLength(2);

    const patchRes = await request(app)
      .patch(`/api/health-context/${entryId}`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ value: '20 mg nightly' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.entry.value).toBe('20 mg nightly');
  });

  it('orchestrates multi-agent AI chat across document, health context, research, and reminder agents', async () => {
    const convRes = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${authToken}`)
      .send({});
    expect(convRes.status).toBe(201);
    conversationId = convRes.body.conversation.id;

    const msgRes = await request(app)
      .post(`/api/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        content:
          'Check my lipid panel report and my current medications, explain what LDL means, and remind me to retest cholesterol next week.',
      });

    expect(msgRes.status).toBe(201);
    const routed: string[] = msgRes.body.assistantMessage.routedAgents;
    expect(routed).toContain('document');
    expect(routed).toContain('health_context');
    expect(routed).toContain('research');
    expect(routed).toContain('reminder');
    expect(msgRes.body.assistantMessage.content).toContain('synthetic-lipid-panel.pdf');
    expect(msgRes.body.assistantMessage.content).toContain('Atorvastatin');
    expect(msgRes.body.assistantMessage.content).not.toContain('Should remain hidden from AI');
    expect(msgRes.body.createdReminders.length).toBeGreaterThanOrEqual(1);

    // Verify persistent conversation history & agent activity log
    const historyRes = await request(app)
      .get(`/api/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.messages).toHaveLength(2);

    const activityRes = await request(app)
      .get('/api/agent-activity')
      .set('Authorization', `Bearer ${authToken}`);
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.activities.length).toBeGreaterThanOrEqual(1);
  }, 30000);

  it('creates, completes, and deletes reminders and reflects accurate dashboard counts', async () => {
    const createRem = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        type: 'appointment',
        title: 'Primary Care Follow-Up',
        dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        location: 'Synthetic Health Clinic',
      });
    expect(createRem.status).toBe(201);
    reminderId = createRem.body.reminder.id;

    const completeRem = await request(app)
      .patch(`/api/reminders/${reminderId}`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ status: 'completed' });
    expect(completeRem.status).toBe(200);
    expect(completeRem.body.reminder.status).toBe('completed');

    const dash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${authToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.stats.documentCount).toBe(1);
    expect(dash.body.stats.healthContextCount).toBe(2);
    expect(dash.body.stats.conversationCount).toBe(1);
    expect(dash.body.stats.upcomingReminderCount).toBeGreaterThanOrEqual(1);

    const delRem = await request(app)
      .delete(`/api/reminders/${reminderId}`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(delRem.status).toBe(200);
  });
});
