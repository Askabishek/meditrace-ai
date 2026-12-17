import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Database, KeyRound, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { AgentActivity } from '../types/api';

export function SettingsPage() {
  const { user, capabilities, updateUserProfile, firebaseClientReady } = useAuth();
  const [activities, setActivities] = useState<AgentActivity[]>([]);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDisplayName(user?.displayName || '');
  }, [user]);

  useEffect(() => {
    apiRequest<{ activities: AgentActivity[] }>('/agent-activity')
      .then((res) => setActivities(res.activities))
      .catch(() => {});
  }, []);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateUserProfile({ displayName });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const services = [
    {
      name: 'Firebase Authentication (Client & Server)',
      ok: Boolean(capabilities?.firebaseAuthEnabled && firebaseClientReady),
      detail:
        capabilities?.firebaseAuthEnabled && firebaseClientReady
          ? 'Firebase Auth active (Email/Password & Google Sign-In).'
          : 'Running Local Dev Auth. Add VITE_FIREBASE_* and FIREBASE_SERVICE_ACCOUNT_JSON in .env to enable Firebase Auth & Google Sign-In.',
    },
    {
      name: 'Cloud Firestore Database',
      ok: Boolean(capabilities?.firestoreEnabled),
      detail: capabilities?.firestoreEnabled
        ? 'Connected to Cloud Firestore with user-scoped collections.'
        : 'Running disk-backed local persistence (.local-data). Configure Firebase Admin credentials in .env to switch to Cloud Firestore.',
    },
    {
      name: 'Private Document Storage',
      ok: Boolean(capabilities?.firebaseStorageEnabled),
      detail: capabilities?.firebaseStorageEnabled
        ? 'Connected to private Firebase Storage bucket.'
        : 'Using private local disk storage (.local-data/uploads). Set FIREBASE_STORAGE_BUCKET in .env for Firebase Storage.',
    },
    {
      name: 'Groq AI — Reasoning, Vision & Voice',
      ok: Boolean(capabilities?.groqEnabled),
      detail: capabilities?.groqEnabled
        ? `Connected server-side (${capabilities.reasoningModel} / ${capabilities.visionModel} / ${capabilities.transcriptionModel}).`
        : 'Add GROQ_API_KEY in .env (server-side) to enable Groq agent reasoning, document vision, and Whisper voice transcription.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <h1 className="text-2xl font-bold text-[#0B1F3A]">System Status &amp; Agent Activity</h1>
        <p className="text-sm text-slate-500 mt-1">
          Inspect connected cloud services, manage your account display name, and audit multi-agent orchestrator executions.
        </p>
      </div>

      {/* Cloud Service Readiness */}
      <div className="grid md:grid-cols-2 gap-4">
        {services.map((svc) => (
          <div
            key={svc.name}
            className="bg-white rounded-2xl border border-slate-200 p-5 flex items-start gap-3.5"
          >
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                svc.ok ? 'bg-teal-50 text-teal-700' : 'bg-amber-50 text-amber-700'
              }`}
            >
              {svc.ok ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#0B1F3A]">{svc.name}</h2>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                    svc.ok
                      ? 'bg-teal-100 text-teal-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {svc.ok ? 'Connected' : 'Config Needed'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{svc.detail}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Account Settings */}
        <form
          onSubmit={handleSaveName}
          className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 self-start"
        >
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-teal-600" />
            <h2 className="text-base font-bold text-[#0B1F3A]">Account Profile</h2>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="text"
              disabled
              value={user?.email || ''}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Display Name
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#13325C] text-white text-sm font-semibold cursor-pointer"
          >
            {saved ? 'Profile Updated' : 'Update Profile'}
          </button>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
            <span>
              API secrets remain server-side only and are never exposed to the browser bundle.
            </span>
          </div>
        </form>

        {/* Agent Activity Log */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Cpu className="w-4 h-4 text-teal-600" />
            <h2 className="text-base font-bold text-[#0B1F3A]">
              Agent Orchestrator Activity Log ({activities.length})
            </h2>
          </div>
          {activities.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No agent routing events recorded yet. Send a message in the AI Assistant to see orchestration logs.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {activities.map((act) => (
                <div
                  key={act.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0B1F3A]">{act.orchestratorIntent}</span>
                    <span className="text-slate-500">
                      {act.latencyMs} ms • {new Date(act.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-600">{act.summary}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {act.agentsInvoked.map((a) => (
                      <span
                        key={a}
                        className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-semibold text-[10px]"
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
