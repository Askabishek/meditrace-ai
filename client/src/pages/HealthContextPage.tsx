import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Edit3,
  HeartPulse,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { HealthContextCategory, HealthContextEntry } from '../types/api';

const CATEGORIES: Array<{ value: HealthContextCategory; label: string }> = [
  { value: 'condition', label: 'Condition' },
  { value: 'medication', label: 'Medication' },
  { value: 'allergy', label: 'Allergy' },
  { value: 'vital', label: 'Vital / Measurement' },
  { value: 'lifestyle', label: 'Lifestyle' },
  { value: 'note', label: 'Clinical Note' },
];

export function HealthContextPage() {
  const { user, updateUserProfile } = useAuth();
  const [entries, setEntries] = useState<HealthContextEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Entry form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<HealthContextCategory>('condition');
  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const [notes, setNotes] = useState('');
  const [authorizedForAi, setAuthorizedForAi] = useState(true);
  const [saving, setSaving] = useState(false);

  // Basic profile health fields
  const [bloodType, setBloodType] = useState(user?.bloodType || '');
  const [dateOfBirth, setDateOfBirth] = useState(user?.dateOfBirth || '');
  const [emergencyContact, setEmergencyContact] = useState(user?.emergencyContact || '');
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    setBloodType(user?.bloodType || '');
    setDateOfBirth(user?.dateOfBirth || '');
    setEmergencyContact(user?.emergencyContact || '');
  }, [user]);

  const loadEntries = async () => {
    try {
      setError(null);
      const res = await apiRequest<{ entries: HealthContextEntry[] }>('/health-context');
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load health context.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEntries();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setCategory('condition');
    setTitle('');
    setValue('');
    setNotes('');
    setAuthorizedForAi(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = { category, title, value, notes, authorizedForAi };
      if (editingId) {
        await apiRequest(`/health-context/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/health-context', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      resetForm();
      await loadEntries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (entry: HealthContextEntry) => {
    setEditingId(entry.id);
    setCategory(entry.category);
    setTitle(entry.title);
    setValue(entry.value);
    setNotes(entry.notes);
    setAuthorizedForAi(entry.authorizedForAi);
  };

  const handleToggleAiAuth = async (entry: HealthContextEntry) => {
    const res = await apiRequest<{ entry: HealthContextEntry }>(
      `/health-context/${entry.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ authorizedForAi: !entry.authorizedForAi }),
      }
    );
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? res.entry : e)));
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/health-context/${id}`, { method: 'DELETE' });
    if (editingId === id) resetForm();
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const handleSaveProfileBasics = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateUserProfile({ bloodType, dateOfBirth, emergencyContact });
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <h1 className="text-2xl font-bold text-[#0B1F3A]">Personal Health Context</h1>
        <p className="text-sm text-slate-500 mt-1">
          Save conditions, medications, allergies, and vitals. Only entries marked as AI-authorized are shared with the Health Context Agent.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left Column: Add/Edit Form + Profile Basics */}
        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleSaveEntry}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B1F3A]">
                {editingId ? 'Edit Health Context Entry' : 'Add Health Context'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as HealthContextCategory)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Title / Name
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Atorvastatin, Penicillin Allergy, Resting BP"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Value / Dosage / Status
              </label>
              <input
                type="text"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="e.g., 20 mg once nightly, Mild rash, 118/76 mmHg"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Notes (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Prescribing physician, start date, or personal observations..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={authorizedForAi}
                onChange={(e) => setAuthorizedForAi(e.target.checked)}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span>Authorize Health Context Agent to read this entry</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Entry' : 'Save Entry'}</span>
            </button>
          </form>

          {/* Profile Health Basics */}
          <form
            onSubmit={handleSaveProfileBasics}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
          >
            <h2 className="text-base font-bold text-[#0B1F3A]">Profile Health Basics</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Blood Type
                </label>
                <input
                  type="text"
                  value={bloodType}
                  onChange={(e) => setBloodType(e.target.value)}
                  placeholder="O+"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Date of Birth
                </label>
                <input
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Emergency Contact
              </label>
              <input
                type="text"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="Name & phone number"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#13325C] text-white text-sm font-semibold cursor-pointer"
            >
              {profileSaved ? 'Saved!' : 'Save Profile Basics'}
            </button>
          </form>
        </div>

        {/* Right Column: Entries List */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#0B1F3A] mb-4">
            Saved Health Context ({entries.length})
          </h2>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading context...</div>
          ) : entries.length === 0 ? (
            <div className="py-14 text-center text-slate-500 text-sm">
              <HeartPulse className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p>No personal health context items saved yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#0B1F3A] text-white">
                        {entry.category}
                      </span>
                      <span className="text-sm font-bold text-slate-900">{entry.title}</span>
                      <span className="text-sm font-medium text-teal-700">{entry.value}</span>
                    </div>
                    {entry.notes && (
                      <p className="text-xs text-slate-600">{entry.notes}</p>
                    )}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => handleToggleAiAuth(entry)}
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border cursor-pointer ${
                          entry.authorizedForAi
                            ? 'bg-teal-50 text-teal-800 border-teal-200'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}
                      >
                        {entry.authorizedForAi ? (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>AI Authorized</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>Private (Hidden from AI)</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(entry)}
                      className="p-2 rounded-lg text-slate-500 hover:text-[#0B1F3A] hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
                      aria-label="Edit entry"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
