import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  BotMessageSquare,
  CalendarClock,
  CheckCircle2,
  Cpu,
  FileText,
  HeartPulse,
  MessageSquare,
  Plus,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { DashboardPayload } from '../types/api';

const AGENT_BADGES: Record<string, string> = {
  document: 'bg-sky-100 text-sky-800',
  health_context: 'bg-teal-100 text-teal-800',
  research: 'bg-indigo-100 text-indigo-800',
  reminder: 'bg-amber-100 text-amber-800',
};

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    try {
      setError(null);
      const res = await apiRequest<DashboardPayload>('/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const handleCompleteReminder = async (id: string) => {
    await apiRequest(`/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed' }),
    });
    await loadDashboard();
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 rounded-2xl bg-slate-200/70" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0B1F3A] via-[#102B50] to-[#0D4C5C] text-white p-6 sm:p-7 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-teal-300 font-semibold mb-1">
            Personal Health Overview
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold">
            Welcome, {user?.displayName || 'Patient'}
          </h1>
          <p className="text-sm text-slate-200/90 mt-1">
            Your medical documents, authorized health context, AI consultations, and reminders are synced in one private workspace.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 shrink-0">
          <Link
            to="/records"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-[#0B1F3A] font-semibold text-sm transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Record</span>
          </Link>
          <Link
            to="/assistant"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors border border-white/15"
          >
            <BotMessageSquare className="w-4 h-4" />
            <span>Ask Assistant</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          to="/records"
          className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-teal-400 transition-colors shadow-2xs"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Medical Records
            </span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F3A]">
            {data?.stats.documentCount ?? 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">PDFs &amp; clinical images stored</div>
        </Link>

        <Link
          to="/reminders"
          className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-teal-400 transition-colors shadow-2xs"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Upcoming Reminders
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F3A]">
            {data?.stats.upcomingReminderCount ?? 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">Pending meds &amp; appointments</div>
        </Link>

        <Link
          to="/health-context"
          className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-teal-400 transition-colors shadow-2xs"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Health Context
            </span>
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
              <HeartPulse className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F3A]">
            {data?.stats.healthContextCount ?? 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">Saved conditions, meds &amp; vitals</div>
        </Link>

        <Link
          to="/assistant"
          className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-teal-400 transition-colors shadow-2xs"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Conversations
            </span>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <MessageSquare className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F3A]">
            {data?.stats.conversationCount ?? 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">Persistent AI threads</div>
        </Link>
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="text-sm font-bold text-[#0B1F3A] mb-3">Quick Actions</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            to="/records"
            className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 transition-colors"
          >
            <Upload className="w-4 h-4 text-teal-600 shrink-0" />
            <span className="text-sm font-medium text-slate-800">Upload Lab Report</span>
          </Link>
          <Link
            to="/assistant"
            className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 transition-colors"
          >
            <BotMessageSquare className="w-4 h-4 text-teal-600 shrink-0" />
            <span className="text-sm font-medium text-slate-800">Start AI Consultation</span>
          </Link>
          <Link
            to="/health-context"
            className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 transition-colors"
          >
            <Plus className="w-4 h-4 text-teal-600 shrink-0" />
            <span className="text-sm font-medium text-slate-800">Add Health Context</span>
          </Link>
          <Link
            to="/reminders"
            className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 transition-colors"
          >
            <CalendarClock className="w-4 h-4 text-teal-600 shrink-0" />
            <span className="text-sm font-medium text-slate-800">Schedule Reminder</span>
          </Link>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Recent Records */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#0B1F3A]">Recent Records</h2>
            <Link
              to="/records"
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {data?.recentRecords.length ? (
            <div className="space-y-3">
              {data.recentRecords.map((doc) => (
                <Link
                  key={doc.id}
                  to="/records"
                  className="block p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {doc.fileName}
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 capitalize shrink-0">
                      {doc.category.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{doc.summary}</p>
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-500 text-sm">
              <FileText className="w-8 h-8 text-slate-300 mb-2" />
              <p>No medical documents uploaded yet.</p>
            </div>
          )}
        </div>

        {/* Upcoming Reminders */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#0B1F3A]">Upcoming Reminders</h2>
            <Link
              to="/reminders"
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {data?.upcomingReminders.length ? (
            <div className="space-y-3">
              {data.upcomingReminders.map((rem) => (
                <div
                  key={rem.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        {rem.type}
                      </span>
                      <span className="text-xs text-slate-500">
                        {new Date(rem.dueAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1 truncate">
                      {rem.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCompleteReminder(rem.id)}
                    title="Mark as completed"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-teal-50 transition-colors shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-500 text-sm">
              <Bell className="w-8 h-8 text-slate-300 mb-2" />
              <p>No pending reminders scheduled.</p>
            </div>
          )}
        </div>

        {/* Recent Conversations & Agent Routing */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#0B1F3A]">Recent Conversations</h2>
            <Link
              to="/assistant"
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
            >
              <span>Open chat</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {data?.recentConversations.length ? (
            <div className="space-y-3">
              {data.recentConversations.map((conv) => (
                <Link
                  key={conv.id}
                  to={`/assistant?c=${conv.id}`}
                  className="block p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition-colors"
                >
                  <div className="text-sm font-semibold text-slate-900 truncate">{conv.title}</div>
                  {conv.lastMessagePreview && (
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                      {conv.lastMessagePreview}
                    </p>
                  )}
                  {conv.activeAgents.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {conv.activeAgents.map((agent) => (
                        <span
                          key={agent}
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            AGENT_BADGES[agent] || 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {agent.replace('_', ' ')}
                        </span>
                      ))}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-500 text-sm">
              <Cpu className="w-8 h-8 text-slate-300 mb-2" />
              <p>Start a conversation with the multi-agent AI assistant.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
