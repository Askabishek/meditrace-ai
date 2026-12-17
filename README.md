# MediTrace AI

**MediTrace AI** is a personal medical intelligence assistant built with React, TypeScript, Node.js, Firebase Authentication, Cloud Firestore, Firebase Storage, and the Groq API.

> **Disclaimer:** MediTrace AI is an informational and record-organization tool. It does not provide medical diagnoses or replace licensed healthcare professionals.

---

## Architecture & Core Features

- **Authentication**: Email/password registration, Google Sign-In, protected routes, and persistent sessions via Firebase Auth (with an explicit Local Dev Mode fallback when cloud credentials are not yet configured).
- **Dashboard**: Real-time summary of medical record count, upcoming reminders, health context count, recent records, recent conversations, and agent activity.
- **Medical Records Vault**: Upload PDF and medical image files (`PNG`, `JPEG`, `WEBP`, up to 15 MB) with magic-byte validation, owner-scoped private storage, readable text extraction (`pdf-parse` + Groq Vision), report summaries, inline private preview, and editing/deletion.
- **Personal Health Context**: Save, edit, delete, and toggle **AI Authorization** on conditions, medications, allergies, vitals, and notes.
- **Unified AI Assistant & 4-Agent Orchestrator**:
  - **Central Orchestrator**: Classifies user queries and routes single- or multi-agent execution within **one conversational thread**.
  - **Document Agent**: Answers grounded in the user's uploaded documents with citations.
  - **Health Context Agent**: Reads only user-authorized personal health context entries.
  - **Research Agent**: Explains health topics while distinguishing established clinical consensus from uncertainty.
  - **Reminder Agent**: Creates, updates, and checks healthcare appointments and medication reminders.
- **Firestore Collections**: `userProfiles`, `medicalDocuments`, `extractedTexts`, `healthContexts`, `conversations`, `messages`, `reminders`, and `agentActivities` — secured by `firestore.rules` and `storage.rules`.

---

## Local Setup

1. Install dependencies across root, server, and client:
   ```bash
   npm run install:all
   ```
2. Copy `.env.example` to `.env` and fill in your server-side and Firebase Web SDK secrets:
   ```bash
   cp .env.example .env
   ```
   - `GROQ_API_KEY`: Your Groq API key (kept **server-side only**).
   - `GROQ_REASONING_MODEL`: Defaults to `openai/gpt-oss-120b`.
   - `GROQ_VISION_MODEL`: Defaults to `qwen/qwen3.8-27b`.
   - `GROQ_TRANSCRIPTION_MODEL`: Defaults to `whisper-large-v3-turbo`.
   - `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, and `FIREBASE_SERVICE_ACCOUNT_JSON` (or `GOOGLE_APPLICATION_CREDENTIALS`).
   - `VITE_FIREBASE_*`: Your Firebase Web App configuration for Email/Password and Google Sign-In.
3. Generate synthetic medical test PDFs (optional):
   ```bash
   node scripts/create-synthetic-records.mjs
   ```
4. Start the development servers (API on `:4000`, React frontend on `:5173`):
   ```bash
   npm run dev
   ```

---

## Verification & Testing

```bash
# Typecheck server and client
npm run typecheck

# Run server integration tests (auth, upload, isolation, multi-agent routing, reminders)
npm test

# Build production bundles
npm run build
```

---

## Deployment Preparation

- **Firebase Rules & Hosting**: Deploy `firestore.rules`, `firestore.indexes.json`, and `storage.rules` via:
  ```bash
  npx firebase-tools deploy --only firestore,storage
  ```
- **Container / Cloud Run Backend + Frontend**: A production `Dockerfile` is included at the repository root. Build and deploy the unified container with `NODE_ENV=production`, `ALLOW_LOCAL_DEV_FALLBACK=false`, and your server-side `GROQ_API_KEY` and Firebase Admin secrets configured in Cloud Run / Secret Manager.
- **GitHub Actions CI**: `.github/workflows/ci.yml` runs dependency installation, TypeScript typechecking, integration tests, and production builds on push/PR to `main`.
