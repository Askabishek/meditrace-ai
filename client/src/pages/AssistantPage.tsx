import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BotMessageSquare,
  ChevronDown,
  ChevronUp,
  Cpu,
  Mic,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AgentName, ChatMessage, Conversation } from '../types/api';

const AGENT_META: Record<AgentName, { label: string; badgeClass: string }> = {
  document: { label: 'Document Agent', badgeClass: 'bg-sky-100 text-sky-800 border-sky-200' },
  health_context: {
    label: 'Health Context Agent',
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
  },
  research: {
    label: 'Research Agent',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  reminder: {
    label: 'Reminder Agent',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
};

const STARTER_PROMPTS = [
  'Summarize my latest uploaded lab report and check it against my saved health context.',
  'Explain what elevated LDL cholesterol means, separating established science from uncertainty.',
  'Remind me to take my morning medication daily at 8:00 AM and review my upcoming appointments.',
];

export function AssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [expandedTraceIds, setExpandedTraceIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);

  const loadMessages = async (convId: string) => {
    const res = await apiRequest<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/conversations/${convId}/messages`
    );
    setActiveConv(res.conversation);
    setMessages(res.messages);
  };

  const loadConversations = async (preferredId?: string | null) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ conversations: Conversation[] }>('/conversations');
      setConversations(res.conversations);
      const targetId =
        preferredId || searchParams.get('c') || res.conversations[0]?.id || null;
      if (targetId && res.conversations.some((c) => c.id === targetId)) {
        await loadMessages(targetId);
      } else {
        setActiveConv(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const handleNewConversation = async () => {
    setError(null);
    const res = await apiRequest<{ conversation: Conversation }>('/conversations', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConv(res.conversation);
    setMessages([]);
    setSearchParams({ c: res.conversation.id });
  };

  const handleDeleteConversation = async (convId: string) => {
    await apiRequest(`/conversations/${convId}`, { method: 'DELETE' });
    const next = conversations.filter((c) => c.id !== convId);
    setConversations(next);
    if (activeConv?.id === convId) {
      if (next[0]) {
        await loadMessages(next[0].id);
        setSearchParams({ c: next[0].id });
      } else {
        setActiveConv(null);
        setMessages([]);
        setSearchParams({});
      }
    }
  };

  const handleSend = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    setError(null);
    setSending(true);
    if (!textOverride) setInput('');

    try {
      let conv = activeConv;
      if (!conv) {
        const created = await apiRequest<{ conversation: Conversation }>('/conversations', {
          method: 'POST',
          body: JSON.stringify({}),
        });
        conv = created.conversation;
        setConversations((prev) => [conv!, ...prev]);
        setActiveConv(conv);
        setSearchParams({ c: conv.id });
      }

      const optimisticUser: ChatMessage = {
        id: `temp_${Date.now()}`,
        conversationId: conv.id,
        userId: conv.userId,
        role: 'user',
        content: text,
        routedAgents: [],
        agentBreakdown: [],
        citations: [],
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, optimisticUser]);

      const res = await apiRequest<{
        conversation: Conversation;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>(`/conversations/${conv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });

      setActiveConv(res.conversation);
      setConversations((prev) =>
        [res.conversation, ...prev.filter((c) => c.id !== res.conversation.id)]
      );
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        res.userMessage,
        res.assistantMessage,
      ]);
      setExpandedTraceIds((prev) => ({ ...prev, [res.assistantMessage.id]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleVoice = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported by this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      const preferredMimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = preferredMimeType
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setTranscribing(true);
        try {
          const blob = new Blob(recordingChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          if (blob.size === 0) {
            throw new Error('The recorded voice message was empty.');
          }
          const extension = blob.type.includes('mp4')
            ? 'm4a'
            : blob.type.includes('ogg')
              ? 'ogg'
              : 'webm';
          const formData = new FormData();
          formData.append('file', blob, `voice.${extension}`);
          const res = await apiRequest<{ text: string }>('/voice/transcriptions', {
            method: 'POST',
            body: formData,
          });
          await handleSend(res.text);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to transcribe voice input.');
        } finally {
          setTranscribing(false);
        }
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to access the microphone.');
    }
  };

  const toggleTrace = (id: string) => {
    setExpandedTraceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="grid lg:grid-cols-12 gap-5 min-h-[calc(100vh-11rem)]">
      {/* Persistent Conversations Sidebar */}
      <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col">
        <button
          type="button"
          onClick={handleNewConversation}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0B1F3A] hover:bg-[#13325C] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>New Consultation</span>
        </button>

        <div className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-400 px-1">
          Chat History
        </div>

        <div className="mt-2 flex-1 space-y-1.5 overflow-y-auto max-h-[540px]">
          {loading ? (
            <div className="text-xs text-slate-500 p-3">Loading history...</div>
          ) : conversations.length === 0 ? (
            <div className="text-xs text-slate-500 p-3">
              No consultations yet. Ask a question to start.
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-colors ${
                  activeConv?.id === conv.id
                    ? 'bg-teal-50 border-teal-400 text-[#0B1F3A]'
                    : 'bg-slate-50/70 border-transparent hover:bg-slate-100 text-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchParams({ c: conv.id });
                    void loadMessages(conv.id);
                  }}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="text-xs font-semibold truncate">{conv.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {conv.messageCount} messages
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConversation(conv.id)}
                  className="opacity-60 hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Unified Multi-Agent Chat Workspace */}
      <div className="lg:col-span-9 bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
              <BotMessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#0B1F3A]">
                MediTrace AI Health Assistant
              </h1>
              <p className="text-xs text-slate-500">
                Central Orchestrator routes across Document, Health Context, Research &amp; Reminder agents
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-full">
            <ShieldAlert className="w-3.5 h-3.5 text-teal-600" />
            <span>Non-diagnostic educational support</span>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 p-5 space-y-5 overflow-y-auto max-h-[600px]">
          {messages.length === 0 ? (
            <div className="py-10 max-w-2xl mx-auto text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-[#0B1F3A] text-teal-300 flex items-center justify-center mx-auto">
                <Cpu className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#0B1F3A]">
                  One Unified Assistant for All Your Health Questions
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Ask complex questions that combine your uploaded records, personal health context, medical concepts, and reminders.
                </p>
              </div>
              <div className="grid gap-2.5 text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="p-3.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-sm text-slate-700 transition-colors cursor-pointer"
                  >
                    &ldquo;{prompt}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const traceOpen = Boolean(expandedTraceIds[msg.id]);
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl p-4 ${
                      isUser
                        ? 'bg-[#0B1F3A] text-white'
                        : 'bg-slate-50 border border-slate-200 text-slate-900'
                    }`}
                  >
                    <div className="text-sm leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </div>

                    {/* Multi-Agent Orchestrator Trace */}
                    {!isUser && msg.routedAgents.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-slate-500 mr-1">
                              Agents routed:
                            </span>
                            {msg.routedAgents.map((agent) => (
                              <span
                                key={agent}
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                  AGENT_META[agent]?.badgeClass || 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {AGENT_META[agent]?.label || agent}
                              </span>
                            ))}
                          </div>
                          {msg.agentBreakdown.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleTrace(msg.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                            >
                              <span>{traceOpen ? 'Hide trace' : 'Agent details'}</span>
                              {traceOpen ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        {traceOpen && (
                          <div className="grid gap-2 pt-1">
                            {msg.agentBreakdown.map((item) => (
                              <div
                                key={item.agent}
                                className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs"
                              >
                                <div className="font-bold text-[#0B1F3A]">{item.label}</div>
                                <div className="text-slate-600 mt-0.5">{item.summary}</div>
                                {item.sources.length > 0 && (
                                  <div className="text-[11px] text-teal-700 mt-1">
                                    Sources: {item.sources.join(' • ')}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-600 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-teal-600 animate-spin" />
                <span>Orchestrating specialized agents...</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="mx-5 mb-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-4 border-t border-slate-200 bg-white flex items-end gap-3"
        >
          <button
            type="button"
            onClick={() => void handleToggleVoice()}
            disabled={sending || transcribing}
            aria-label={recording ? 'Stop voice recording' : 'Start voice recording'}
            title={recording ? 'Stop recording' : 'Record voice message'}
            className={`p-3 rounded-xl border transition-colors disabled:opacity-50 ${
              recording
                ? 'bg-rose-600 border-rose-600 text-white'
                : 'bg-white border-slate-300 text-slate-600 hover:border-teal-500 hover:text-teal-700'
            }`}
          >
            <Mic className={`w-5 h-5 ${recording ? 'animate-pulse' : ''}`} />
          </button>
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Ask about your uploaded reports, saved health context, medical topics, or reminders..."
            className="flex-1 resize-none rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={sending || transcribing || !input.trim()}
            className="px-4 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">
              {transcribing ? 'Transcribing...' : 'Send'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
