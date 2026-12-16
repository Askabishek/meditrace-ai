import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Circle,
  Edit3,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Reminder, ReminderRecurrence, ReminderType } from '../types/api';

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RemindersPage() {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [filter, setFilter] = useState<'pending' | 'completed' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<ReminderType>('medication');
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState(() =>
    toLocalInputValue(new Date(Date.now() + 3600 * 1000).toISOString())
  );
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>('none');
  const [dosage, setDosage] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReminders = async () => {
    try {
      setError(null);
      const res = await apiRequest<{ reminders: Reminder[] }>('/reminders');
      setReminders(res.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reminders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReminders();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setType('medication');
    setTitle('');
    setDueAt(toLocalInputValue(new Date(Date.now() + 3600 * 1000).toISOString()));
    setRecurrence('none');
    setDosage('');
    setLocation('');
    setDescription('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        type,
        title,
        dueAt: new Date(dueAt).toISOString(),
        recurrence,
        dosage,
        location,
        description,
      };

      if (editingId) {
        await apiRequest(`/reminders/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/reminders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      resetForm();
      await loadReminders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save reminder.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (rem: Reminder) => {
    setEditingId(rem.id);
    setType(rem.type);
    setTitle(rem.title);
    setDueAt(toLocalInputValue(rem.dueAt));
    setRecurrence(rem.recurrence);
    setDosage(rem.dosage);
    setLocation(rem.location);
    setDescription(rem.description);
  };

  const handleToggleStatus = async (rem: Reminder) => {
    const nextStatus = rem.status === 'pending' ? 'completed' : 'pending';
    const res = await apiRequest<{ reminder: Reminder }>(`/reminders/${rem.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    setReminders((prev) => prev.map((r) => (r.id === rem.id ? res.reminder : r)));
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/reminders/${id}`, { method: 'DELETE' });
    if (editingId === id) resetForm();
    setReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const visibleReminders = reminders.filter((r) =>
    filter === 'all' ? true : r.status === filter
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Care &amp; Medication Reminders</h1>
          <p className="text-sm text-slate-500 mt-1">
            Schedule medications, doctor appointments, and lab follow-ups — manually or directly through the AI Assistant.
          </p>
        </div>

        <div className="flex gap-1 p-1 rounded-xl bg-slate-100 self-start">
          {(['pending', 'completed', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                filter === tab
                  ? 'bg-white text-[#0B1F3A] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'pending' ? 'Upcoming' : tab}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 self-start"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1F3A]">
              {editingId ? 'Edit Reminder' : 'Create Reminder'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ReminderType)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="medication">Medication</option>
                <option value="appointment">Appointment</option>
                <option value="followup">Lab Follow-Up</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Recurrence
              </label>
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as ReminderRecurrence)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="none">One-time</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Metformin 500mg or Cardiology Checkup"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Date &amp; Time
            </label>
            <input
              type="datetime-local"
              required
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          {type === 'medication' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Dosage Instructions (optional)
              </label>
              <input
                type="text"
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="e.g., 1 tablet with breakfast"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Clinic / Location (optional)
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., City Heart Clinic, Suite 4B"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Fasting instructions, questions for doctor..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Saving...' : editingId ? 'Update Reminder' : 'Add Reminder'}</span>
          </button>
        </form>

        {/* Reminders List */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#0B1F3A] mb-4">
            {filter === 'pending' ? 'Upcoming' : filter === 'completed' ? 'Completed' : 'All'} Reminders ({visibleReminders.length})
          </h2>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading reminders...</div>
          ) : visibleReminders.length === 0 ? (
            <div className="py-14 text-center text-slate-500 text-sm">
              <Bell className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p>No reminders in this view.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleReminders.map((rem) => {
                const isDone = rem.status === 'completed';
                return (
                  <div
                    key={rem.id}
                    className={`p-4 rounded-xl border flex items-start justify-between gap-3 ${
                      isDone
                        ? 'bg-slate-50/70 border-slate-200 opacity-75'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(rem)}
                        className="mt-0.5 text-teal-600 hover:text-teal-700 cursor-pointer shrink-0"
                        title={isDone ? 'Reopen reminder' : 'Mark complete'}
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : (
                          <Circle className="w-5 h-5 text-slate-400" />
                        )}
                      </button>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            {rem.type}
                          </span>
                          {rem.recurrence !== 'none' && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 capitalize">
                              {rem.recurrence}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-sm font-bold text-slate-900 ${
                            isDone ? 'line-through text-slate-500' : ''
                          }`}
                        >
                          {rem.title}
                        </div>
                        <div className="text-xs text-slate-600 flex items-center gap-1.5">
                          <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{new Date(rem.dueAt).toLocaleString()}</span>
                        </div>
                        {rem.dosage && (
                          <div className="text-xs text-teal-800">Dosage: {rem.dosage}</div>
                        )}
                        {rem.location && (
                          <div className="text-xs text-slate-600">Location: {rem.location}</div>
                        )}
                        {rem.description && (
                          <p className="text-xs text-slate-500">{rem.description}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEdit(rem)}
                        className="p-2 rounded-lg text-slate-500 hover:text-[#0B1F3A] hover:bg-white cursor-pointer"
                        aria-label="Edit reminder"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(rem.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        aria-label="Delete reminder"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
