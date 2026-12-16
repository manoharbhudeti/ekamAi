import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MarkdownRenderer from './components/MarkdownRenderer.jsx';
import { useSpeechRecognition } from './hooks/useSpeechRecognition.js';

const THEME_STORAGE_KEY = 'voxtext-theme';
const PREFS_STORAGE_KEY = 'verve-output-prefs-v2';
const MAX_TEXTAREA_HEIGHT = 120;

const DEFAULT_CANDIDATE_PROFILE = `Name: Manohar Bhudeti (Hyderabad, Telangana, India)
Role: .NET Full Stack Developer (2+ years experience in product-based development)
Current Job: Associate Software Engineer at CGS Inc India (2024–Present)
- Built and maintained BlueCherry ERP modules using ASP.NET Core, .NET Core, C#, Angular, SQL Server, EF Core, and LINQ.
- Designed RESTful APIs for ERP workflows and Angular integration; collaborated in Agile/Scrum sprints, code reviews, bug fixing, and production releases.
- Award: Emerging Star of the Team (2025).
Key Project — One Destiny (Event Management Application):
- Built two cross-platform Flutter apps (Customer App & Vendor App) deployed to Web, Google Play Store, and Apple App Store.
- Built backend RESTful APIs in ASP.NET Core, .NET Core, and C# on Microsoft Azure (App Services, Azure SQL) with authentication and performance optimization.
- Built and integrated an Agentic AI agent to answer customer queries using LLM fundamentals, prompt engineering, RAG, and Azure OpenAI.
Skills: C#, Python, C, Angular, TypeScript, React.js, Flutter, ASP.NET Core, .NET Core, ADO.NET, LINQ, EF Core, MS SQL Server, MySQL, Azure, GitHub Actions, CI/CD.
Education: B.Tech (ECE), Pragati Engineering College (2024, 7.82 GPA); Intermediate (9.15), SSC (10).
Certifications: Microsoft SQL AI Developer Associate (DP-800), Power Platform Fundamentals (PL-900), Azure Fundamentals (AZ-900), NPTEL Blockchain, NPTEL Java.
Languages: English, Telugu, Hindi.`;

const DEFAULT_PREFS = {
  candidateMode: true,
  candidateProfile: DEFAULT_CANDIDATE_PROFILE,
  format: 'balanced',
  tone: 'humane',
  customInstructions: '',
};

const FORMAT_OPTIONS = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'bullets', label: 'Bullet Points' },
  { id: 'short', label: 'Ultra Short' },
  { id: 'steps', label: 'Step-by-Step' },
  { id: 'code', label: 'Code & Tech' },
];

const TONE_OPTIONS = [
  { id: 'humane', label: 'Humane (Natural)' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'simple', label: 'Simple (ELI5)' },
  { id: 'professional', label: 'Professional' },
  { id: 'friendly', label: 'Friendly' },
];

const FAST_TEMPLATES = [
  {
    id: 'intro',
    title: 'Tell me about yourself',
    desc: 'Natural 45-second spoken intro.',
    icon: 'person',
    prompt: 'Tell me about yourself and your background.',
  },
  {
    id: 'bluecherry',
    title: 'BlueCherry ERP work',
    desc: 'C#, Angular, SQL & production bugs.',
    icon: 'bolt',
    prompt: 'Walk me through your work on BlueCherry ERP at CGS Inc India.',
  },
  {
    id: 'onedestiny',
    title: 'One Destiny & AI agent',
    desc: 'Flutter, .NET, Azure & RAG story.',
    icon: 'auto_awesome',
    prompt: 'Tell me about One Destiny and how you built the Agentic AI agent.',
  },
  {
    id: 'timeline',
    title: 'ECE & 2+ yrs timeline',
    desc: 'Clear, honest answer on transition.',
    icon: 'schedule',
    prompt: 'You graduated in ECE in 2024—can you explain your 2+ years of experience and transition into software?',
  },
];

const QUICK_CHIPS = [
  {
    label: 'Answer as me',
    icon: 'bolt',
    prompt: 'Answer this interviewer question naturally in my first-person candidate voice.',
  },
  {
    label: '30-sec version',
    prompt: 'Give me a shorter 30-second spoken version of that answer.',
  },
  {
    label: 'Add real example',
    prompt: 'Follow up with a concrete example from BlueCherry ERP or One Destiny.',
  },
];

const STARTER_PROMPTS = [
  'Tell me about yourself and what you do at CGS Inc.',
  'Walk me through how you built the Agentic AI agent in One Destiny.',
  'How do you debug slow EF Core or SQL Server queries in .NET?',
  'Why should we hire you for a .NET full-stack role?',
];

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function formatClockTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getInitialTheme() {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialPrefs() {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      candidateMode: parsed.candidateMode !== false,
      candidateProfile:
        typeof parsed.candidateProfile === 'string' && parsed.candidateProfile.trim()
          ? parsed.candidateProfile.slice(0, 2500)
          : DEFAULT_CANDIDATE_PROFILE,
      format: FORMAT_OPTIONS.some((o) => o.id === parsed.format) ? parsed.format : 'balanced',
      tone: TONE_OPTIONS.some((o) => o.id === parsed.tone) ? parsed.tone : 'humane',
      customInstructions:
        typeof parsed.customInstructions === 'string'
          ? parsed.customInstructions.slice(0, 500)
          : '',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function MaterialIcon({ name, className = 'icon-18' }) {
  return (
    <span className={`material-symbols-outlined ${className}`} aria-hidden="true">
      {name}
    </span>
  );
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorState, setErrorState] = useState(null);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [outputPrefs, setOutputPrefs] = useState(getInitialPrefs);
  const [isPrefsOpen, setIsPrefsOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState('chat');
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [attachedContext, setAttachedContext] = useState(null);
  const [contextDismissed, setContextDismissed] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [exportStatus, setExportStatus] = useState('Export notes');
  const [lastLatencyMs, setLastLatencyMs] = useState(null);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const abortControllerRef = useRef(null);
  const messagesRef = useRef(messages);
  const inputRef = useRef(input);
  const isStreamingRef = useRef(isStreaming);
  const prefsRef = useRef(outputPrefs);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    prefsRef.current = outputPrefs;
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(outputPrefs));
  }, [outputPrefs]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#101413' : '#F7FAF8');
    }
  }, [theme]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setIsPrefsOpen(false);
        setIsDrawerOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [input, resizeTextarea]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming, errorState]);

  const streamAssistantReply = useCallback(async (conversationHistory, assistantMsgId) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);
    setErrorState(null);
    const startedAt = Date.now();
    let recordedTtft = null;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: conversationHistory.map(({ role, content }) => ({ role, content })),
          preferences: prefsRef.current,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errData = {};
        try {
          errData = await response.json();
        } catch {
          // Ignore parse error
        }

        const isRateLimit = response.status === 429 || errData.code === 'RATE_LIMIT';
        const message = isRateLimit
          ? errData.error ||
            'Too many requests right now (free tier limit). Wait a few seconds and tap Retry.'
          : errData.error || `Request failed (${response.status}). Please try again.`;

        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
        setErrorState({
          message,
          isRateLimit,
          retryHistory: conversationHistory,
        });
        return;
      }

      if (!response.body) {
        throw new Error('Streaming response body was unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedAnyText = false;

      const handleSseLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const payloadStr = line.slice(5).trim();
        if (!payloadStr || payloadStr === '[DONE]') return;

        let parsed;
        try {
          parsed = JSON.parse(payloadStr);
        } catch {
          return;
        }

        if (parsed.error) {
          throw new Error(parsed.error);
        }

        if (typeof parsed.model === 'string' && parsed.model) {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, model: parsed.model } : m))
          );
        }

        if (typeof parsed.text === 'string' && parsed.text.length > 0) {
          if (recordedTtft === null) {
            recordedTtft = Date.now() - startedAt;
            setLastLatencyMs(recordedTtft);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, latencyMs: recordedTtft } : m
              )
            );
          }
          receivedAnyText = true;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: m.content + parsed.text } : m
            )
          );
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          handleSseLine(line);
        }
      }

      if (buffer.trim()) {
        handleSseLine(buffer);
      }

      if (!receivedAnyText) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: 'I received an empty response. Please try asking again.' }
              : m
          )
        );
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMsgId && m.content.trim() === ''))
        );
        return;
      }

      setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      setErrorState({
        message:
          err instanceof Error
            ? err.message
            : 'Network error while contacting the assistant.',
        isRateLimit: false,
        retryHistory: conversationHistory,
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
    }
  }, []);

  const sendMessageText = useCallback(
    (rawText, { title, contextText, interrupt = false } = {}) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      if (isStreamingRef.current) {
        if (!interrupt) return;
        abortControllerRef.current?.abort();
      }

      const apiContent = contextText
        ? `Transcript context:\n"${contextText}"\n\nRequest: ${trimmed}`
        : trimmed;

      const userMessage = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        displayContent: trimmed,
        content: apiContent,
        time: formatClockTime(),
      };
      const assistantMsgId = `assistant-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      const nextHistory = [...messagesRef.current, userMessage];
      setMessages([
        ...nextHistory,
        {
          id: assistantMsgId,
          role: 'assistant',
          title:
            title ||
            (prefsRef.current.candidateMode ? 'Your interview answer' : 'Live answer'),
          content: '',
        },
      ]);
      setInput('');
      setAttachedContext(null);
      setErrorState(null);
      setMobileTab('chat');

      streamAssistantReply(nextHistory, assistantMsgId);
    },
    [streamAssistantReply]
  );

  const handleFinalVoiceTranscript = useCallback(
    (transcript) => {
      const clean = transcript.trim();
      if (!clean) return;

      if (autoSendVoice && !inputRef.current.trim()) {
        sendMessageText(clean, { interrupt: true });
      } else {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
        textareaRef.current?.focus();
      }
    },
    [autoSendVoice, sendMessageText]
  );

  const {
    isSupported: isSpeechSupported,
    isListening,
    interimTranscript,
    liveInterimOnly,
    elapsedSeconds,
    transcriptSegments,
    notice: speechNotice,
    permissionDenied: micPermissionDenied,
    startListening,
    stopListening,
    clearTranscript,
    dismissNotice: dismissSpeechNotice,
    showFallbackNotice,
  } = useSpeechRecognition({
    onFinalTranscript: handleFinalVoiceTranscript,
    autoSendOnSilence: autoSendVoice,
  });

  useEffect(() => {
    if (transcriptSegments.length > 0) {
      setContextDismissed(false);
    }
  }, [transcriptSegments.length]);

  const activeTranscriptText = useMemo(() => {
    if (attachedContext?.text) return attachedContext.text;
    if (!contextDismissed && transcriptSegments.length > 0) {
      const joined = transcriptSegments.map((s) => `[${s.time}] ${s.text}`).join('\n');
      return joined.length > 4000 ? joined.slice(-4000) : joined;
    }
    return '';
  }, [attachedContext, contextDismissed, transcriptSegments]);

  const filteredSegments = useMemo(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return transcriptSegments;
    return transcriptSegments.filter((seg) => seg.text.toLowerCase().includes(q));
  }, [transcriptQuery, transcriptSegments]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isStreaming) {
      abortControllerRef.current?.abort();
      return;
    }
    if (isListening) {
      stopListening();
    }
    sendMessageText(input, {
      contextText: attachedContext?.text || undefined,
    });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isStreaming && input.trim()) {
        sendMessageText(input, {
          contextText: attachedContext?.text || undefined,
        });
      }
    }
  };

  const handleMicClick = () => {
    if (!isSpeechSupported || micPermissionDenied) {
      showFallbackNotice();
      textareaRef.current?.focus();
      return;
    }
    startListening();
  };

  const handleTemplateTrigger = (tpl) => {
    setIsDrawerOpen(false);
    sendMessageText(tpl.prompt, {
      title: tpl.title,
      contextText: activeTranscriptText || undefined,
    });
  };

  const handleQuickChip = (chip) => {
    sendMessageText(chip.prompt, {
      title: chip.label,
      contextText: activeTranscriptText || undefined,
    });
  };

  const handleRetry = () => {
    if (!errorState?.retryHistory || isStreaming) return;
    const assistantMsgId = `assistant-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    setMessages([
      ...errorState.retryHistory,
      { id: assistantMsgId, role: 'assistant', title: 'Live answer', content: '' },
    ]);
    streamAssistantReply(errorState.retryHistory, assistantMsgId);
  };

  const handleClearChat = () => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
    }
    if (isListening) {
      stopListening({ discard: true });
    }
    setMessages([]);
    clearTranscript();
    setAttachedContext(null);
    setContextDismissed(false);
    setErrorState(null);
    setLastLatencyMs(null);
    setIsDrawerOpen(false);
  };

  const handleCopyMessage = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportNotes = async () => {
    if (messages.length === 0 && transcriptSegments.length === 0) return;

    const lines = ['# ekamAi — Session Notes', ''];
    if (messages.length > 0) {
      lines.push('## Chat');
      messages.forEach((m) => {
        lines.push(`**${m.role === 'user' ? 'You' : 'Assistant'}:** ${m.displayContent || m.content}`);
        lines.push('');
      });
    }
    if (transcriptSegments.length > 0) {
      lines.push('## Live Transcript');
      transcriptSegments.forEach((s) => {
        lines.push(`- [${s.time}] ${s.text}`);
      });
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setExportStatus('Copied!');
      setTimeout(() => setExportStatus('Export notes'), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const micUnavailable = !isSpeechSupported || micPermissionDenied;
  const hasCustomPrefs =
    !outputPrefs.candidateMode ||
    outputPrefs.format !== 'balanced' ||
    outputPrefs.tone !== 'humane' ||
    outputPrefs.customInstructions.trim().length > 0;

  const showContextChip =
    Boolean(attachedContext) || (!contextDismissed && transcriptSegments.length > 0);
  const contextChipLabel = attachedContext
    ? `Segment · ${attachedContext.time}`
    : `Live transcript · ${transcriptSegments.length} ${
        transcriptSegments.length === 1 ? 'turn' : 'turns'
      }`;

  const renderSidebarContent = () => (
    <>
      <div className="vv-rail-top">
        <div className="vv-brand-row">
          <div className="vv-brand">
            <div className="vv-brand-mark">
              <MaterialIcon name="graphic_eq" className="icon-18" />
            </div>
            <div>
              <div className="vv-brand-name">ekamAi</div>
              <div className="vv-brand-sub">Live Copilot</div>
            </div>
          </div>
          <button
            type="button"
            className="vv-icon-btn"
            onClick={handleClearChat}
            aria-label="New session"
            title="New session"
          >
            <MaterialIcon name="add" className="icon-18" />
          </button>
        </div>

        <section className="vv-template-stack" aria-label="Fast prompt templates">
          <div className="vv-section-head">
            <h2 className="vv-section-label">Fast templates</h2>
            <span className="vv-mono-badge">Sub-2s</span>
          </div>

          {FAST_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="vv-template-card"
              onClick={() => handleTemplateTrigger(tpl)}
            >
              <div className="vv-template-head">
                <h3 className="vv-template-title">{tpl.title}</h3>
                <MaterialIcon name={tpl.icon} className="icon-16" />
              </div>
              <p className="vv-template-desc">{tpl.desc}</p>
            </button>
          ))}
        </section>

        <section className="vv-session-list" aria-label="Current session">
          <h2 className="vv-section-label" style={{ marginBottom: 4 }}>
            Active session
          </h2>
          <button type="button" className="vv-session-btn active" onClick={() => setIsDrawerOpen(false)}>
            <span>Live Voice Chat</span>
            <span className="vv-mono-badge">{isListening ? 'Rec' : 'Live'}</span>
          </button>
        </section>
      </div>

      <div className="vv-rail-footer">
        <div className="vv-user-pill">
          <div className="vv-avatar">MB</div>
          <div>
            <div className="vv-brand-name" style={{ fontSize: 12 }}>
              {outputPrefs.candidateMode ? 'Manohar · Candidate' : 'General Assistant'}
            </div>
            <div className="vv-brand-sub">
              {outputPrefs.candidateMode ? 'Humane 1st-person POV' : 'Standard AI mode'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="vv-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            <MaterialIcon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} />
          </button>
          <button
            type="button"
            className="vv-icon-btn"
            onClick={() => {
              setIsDrawerOpen(false);
              setIsPrefsOpen(true);
            }}
            aria-label="Customize output"
            title="Customize output"
          >
            <MaterialIcon name="tune" />
            {hasCustomPrefs && <span className="vv-dot-badge" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="vv-shell">
      {/* Desktop Left Rail */}
      <aside className="vv-left-rail">{renderSidebarContent()}</aside>

      {/* Mobile Top Header & Tab Switcher */}
      <header className="vv-mobile-header">
        <div className="vv-mobile-bar-row">
          <div className="vv-mobile-title-wrap">
            <button
              type="button"
              className="vv-icon-btn"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="Open templates and settings"
            >
              <MaterialIcon name="menu" />
            </button>
            <div style={{ minWidth: 0 }}>
              <h1 className="vv-mobile-title">ekamAi</h1>
              <span className="vv-mono-badge">
                {outputPrefs.candidateMode ? 'Candidate POV' : 'General AI'}
                {lastLatencyMs ? ` · ${lastLatencyMs} ms` : ''}
              </span>
            </div>
          </div>

          <div className="vv-mobile-actions">
            <button
              type="button"
              className="vv-icon-btn"
              onClick={() => setIsPrefsOpen(true)}
              aria-label="Customize output"
              title="Customize output"
            >
              <MaterialIcon name="tune" />
              {hasCustomPrefs && <span className="vv-dot-badge" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="vv-icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              <MaterialIcon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} />
            </button>
            <button
              type="button"
              className="vv-icon-btn"
              onClick={handleClearChat}
              disabled={messages.length === 0 && transcriptSegments.length === 0 && !errorState}
              aria-label="Clear chat"
              title="Clear chat"
            >
              <MaterialIcon name="delete_outline" />
            </button>
          </div>
        </div>

        <div className="vv-segmented" role="tablist" aria-label="Workspace view">
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'chat'}
            className={`vv-tab-btn ${mobileTab === 'chat' ? 'active' : ''}`}
            onClick={() => setMobileTab('chat')}
          >
            AI Chat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'transcript'}
            className={`vv-tab-btn ${mobileTab === 'transcript' ? 'active' : ''}`}
            onClick={() => setMobileTab('transcript')}
          >
            Live Transcript ({transcriptSegments.length})
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {isDrawerOpen && (
        <div className="vv-drawer-overlay" role="dialog" aria-modal="true" aria-label="Templates and session menu">
          <div className="vv-backdrop" onClick={() => setIsDrawerOpen(false)} />
          <aside className="vv-drawer">{renderSidebarContent()}</aside>
        </div>
      )}

      {/* Center Column: AI Chat & Composer */}
      <main className={`vv-main-col ${mobileTab !== 'chat' ? 'mobile-hidden' : ''}`}>
        <header className="vv-desktop-topbar">
          <div className="vv-topbar-left">
            <h1 className="vv-session-title">
              {outputPrefs.candidateMode ? 'Interview Copilot · Manohar POV' : 'Live Voice Copilot'}
            </h1>
            <span className="vv-status-pill">
              <span className="vv-status-dot" />
              {outputPrefs.candidateMode ? 'Candidate POV' : 'General AI'}
              {lastLatencyMs ? ` · ${lastLatencyMs} ms` : ' · Ready'}
            </span>
          </div>

          <div className="vv-topbar-actions">
            <button
              type="button"
              className="vv-btn-secondary"
              onClick={handleExportNotes}
              disabled={messages.length === 0 && transcriptSegments.length === 0}
            >
              <MaterialIcon name="ios_share" className="icon-16" />
              <span>{exportStatus}</span>
            </button>
            <button
              type="button"
              className="vv-btn-secondary"
              onClick={handleClearChat}
              disabled={messages.length === 0 && transcriptSegments.length === 0 && !errorState}
            >
              <MaterialIcon name="delete_outline" className="icon-16" />
              <span>Clear</span>
            </button>
          </div>
        </header>

        <div className="vv-chat-scroll" aria-live="polite">
          <div className="vv-chat-inner">
            {messages.length === 0 ? (
              <section className="vv-empty-card">
                <div className="vv-empty-head">
                  <MaterialIcon name="auto_awesome" className="icon-18" />
                  <h2>
                    {outputPrefs.candidateMode
                      ? 'Interview Copilot (Candidate POV)'
                      : 'Ask by voice or text'}
                  </h2>
                </div>
                <p>
                  {outputPrefs.candidateMode
                    ? 'Tap Start live mic to listen to the interviewer continuously, or ask a question below. Answers respond in your first-person voice as Manohar Bhudeti.'
                    : 'Tap Start live mic to speak continuously until you turn it off, or pick a prompt below. Replies stream live in clean text.'}
                </p>
                <div className="vv-starter-grid">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="vv-starter-btn"
                      onClick={() => sendMessageText(prompt)}
                    >
                      <span>{prompt}</span>
                      <MaterialIcon name="arrow_forward" className="icon-15" />
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              messages.map((msg, index) => {
                const isLast = index === messages.length - 1;
                const isAssistantStreaming =
                  msg.role === 'assistant' && isStreaming && isLast;

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="vv-user-row">
                      <div className="vv-user-card">
                        <div className="vv-user-meta">
                          <span className="vv-meta-label">Prompt · You</span>
                          <span className="vv-meta-time">{msg.time || 'Now'}</span>
                        </div>
                        <p className="vv-user-text">{msg.displayContent || msg.content}</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <article key={msg.id} className="vv-ai-card">
                    <header className="vv-ai-header">
                      <div className="vv-ai-title-wrap">
                        <MaterialIcon name="auto_awesome" className="icon-18" />
                        <h3 className="vv-ai-title">{msg.title || 'Live answer'}</h3>
                      </div>
                      <span className="vv-mono-badge">
                        {[
                          msg.latencyMs ? `${msg.latencyMs} ms` : null,
                          msg.model || null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Streaming'}
                      </span>
                    </header>

                    {msg.content ? (
                      <div>
                        <MarkdownRenderer content={msg.content} />
                        {isAssistantStreaming && (
                          <span className="stream-cursor" aria-label="Streaming response" />
                        )}
                      </div>
                    ) : (
                      <div className="typing-indicator" aria-label="Assistant is thinking">
                        <span />
                        <span />
                        <span />
                      </div>
                    )}

                    {msg.content && !isAssistantStreaming && (
                      <footer className="vv-ai-footer">
                        <button
                          type="button"
                          className="vv-copy-pill"
                          onClick={() => handleCopyMessage(msg)}
                        >
                          <MaterialIcon name="content_copy" className="icon-14" />
                          <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy answer'}</span>
                        </button>
                        <span className="vv-meta-time">Text response</span>
                      </footer>
                    )}
                  </article>
                );
              })
            )}

            {errorState && (
              <div
                role="alert"
                className={`vv-error-card ${errorState.isRateLimit ? 'rate-limit' : ''}`}
              >
                <div className="vv-error-text">
                  <strong>
                    {errorState.isRateLimit ? 'Rate limit reached' : 'Unable to reply'}
                  </strong>
                  <span>{errorState.message}</span>
                </div>
                <button type="button" className="vv-retry-btn" onClick={handleRetry}>
                  Retry
                </button>
              </div>
            )}

            <div ref={messagesEndRef} className="scroll-anchor" />
          </div>
        </div>

        {/* Sticky Bottom Quick Chips & Composer */}
        <div className="vv-composer-dock">
          <div className="vv-composer-inner">
            <div className="vv-quick-chips" role="group" aria-label="Quick templates">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="vv-chip-btn"
                  onClick={() => handleQuickChip(chip)}
                >
                  {chip.icon && <MaterialIcon name={chip.icon} className="icon-14" />}
                  <span>{chip.label}</span>
                </button>
              ))}
            </div>

            <form className="vv-composer-box" onSubmit={handleSubmit}>
              {(showContextChip || isListening) && (
                <div className="vv-composer-top">
                  {showContextChip ? (
                    <span className="vv-context-chip">
                      <span>{contextChipLabel}</span>
                      <button
                        type="button"
                        className="vv-chip-close"
                        onClick={() => {
                          setAttachedContext(null);
                          setContextDismissed(true);
                        }}
                        aria-label="Remove transcript context"
                      >
                        <MaterialIcon name="close" className="icon-14" />
                      </button>
                    </span>
                  ) : (
                    <span />
                  )}

                  {isListening && (
                    <div className="vv-eq-status" role="status" aria-live="assertive">
                      <div className="vv-eq-bars" aria-hidden="true">
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </div>
                      <span className="vv-mono-badge">
                        Listening · {formatDuration(elapsedSeconds)}
                        {autoSendVoice ? ' · 3s auto-send' : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {isListening && (
                <div className="vv-live-preview">
                  {interimTranscript ||
                    (autoSendVoice
                      ? 'Speak freely — auto-sends after 3s pause while mic stays on.'
                      : 'Speak freely — mic stays on until you tap Stop live mic.')}
                </div>
              )}

              {speechNotice && !isListening && (
                <div className="vv-speech-notice" role="status">
                  <span>{speechNotice}</span>
                  <button
                    type="button"
                    className="notice-dismiss"
                    onClick={dismissSpeechNotice}
                    aria-label="Dismiss voice notice"
                  >
                    ×
                  </button>
                </div>
              )}

              <textarea
                ref={textareaRef}
                className="vv-textarea"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isListening
                    ? 'Listening live...'
                    : micUnavailable
                    ? 'Type your question...'
                    : 'Ask anything or tap Start live mic...'
                }
                aria-label="Message input"
                enterKeyHint="send"
              />

              <div className="vv-composer-actions">
                <div className="vv-mic-controls">
                  <button
                    type="button"
                    className={`vv-mic-btn ${isListening ? 'active' : ''} ${
                      micUnavailable ? 'fallback' : ''
                    }`}
                    onClick={handleMicClick}
                    aria-pressed={isListening}
                    aria-label={
                      isListening
                        ? 'Stop live mic'
                        : micUnavailable
                        ? 'Voice input unavailable — tap for details'
                        : 'Start live mic'
                    }
                  >
                    <MaterialIcon name={isListening ? 'stop_circle' : 'mic'} className="icon-16" />
                    <span>
                      {isListening
                        ? 'Stop live mic'
                        : micUnavailable
                        ? 'Mic unavailable'
                        : 'Start live mic'}
                    </span>
                  </button>

                  {isSpeechSupported && !micPermissionDenied && (
                    <label className="vv-auto-send">
                      <input
                        type="checkbox"
                        checked={autoSendVoice}
                        onChange={(e) => setAutoSendVoice(e.target.checked)}
                      />
                      <span>Auto-send (3s)</span>
                    </label>
                  )}
                </div>

                <button
                  type="submit"
                  className={`vv-send-btn ${isStreaming ? 'stop' : ''}`}
                  disabled={!isStreaming && !input.trim()}
                  aria-label={isStreaming ? 'Stop generating' : 'Send message'}
                  title={isStreaming ? 'Stop generating' : 'Send message'}
                >
                  <MaterialIcon name={isStreaming ? 'stop' : 'arrow_upward'} className="icon-18" />
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>

      {/* Right Panel (Desktop) / Tab 2 (Mobile): Live Transcript */}
      <aside className={`vv-transcript-panel ${mobileTab !== 'transcript' ? 'mobile-hidden' : ''}`}>
        <div className="vv-transcript-header">
          <div className="vv-transcript-title-wrap">
            <h2>Live transcript</h2>
            <span className="vv-count-pill">{transcriptSegments.length}</span>
          </div>
          <span className="vv-meta-time">
            {isListening ? formatDuration(elapsedSeconds) : 'Ready'}
          </span>
        </div>

        <label className="vv-search-wrap">
          <span className="vv-search-icon">
            <MaterialIcon name="search" className="icon-16" />
          </span>
          <input
            type="search"
            className="vv-search-input"
            value={transcriptQuery}
            onChange={(e) => setTranscriptQuery(e.target.value)}
            placeholder="Filter transcript..."
            aria-label="Filter transcript"
          />
        </label>

        <div className="vv-transcript-list">
          {filteredSegments.length === 0 && !isListening ? (
            <div className="vv-transcript-empty">
              {transcriptSegments.length === 0
                ? 'Tap Start live mic to capture spoken phrases with timestamps in real time.'
                : 'No transcript turns match your filter.'}
            </div>
          ) : (
            filteredSegments.map((seg) => (
              <article key={seg.id} className="vv-turn-card">
                <div className="vv-turn-head">
                  <span className="vv-speaker-name">Spoken</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="vv-ask-seg-btn"
                      onClick={() => {
                        setAttachedContext({ time: seg.time, text: seg.text });
                        setMobileTab('chat');
                        textareaRef.current?.focus();
                      }}
                    >
                      Ask AI
                    </button>
                    <span className="vv-meta-time">{seg.time}</span>
                  </div>
                </div>
                <p className="vv-turn-body">{seg.text}</p>
              </article>
            ))
          )}

          {isListening && (
            <article className="vv-turn-card speaking">
              <div className="vv-turn-head">
                <span className="vv-speaker-name">Speaking · Live</span>
                <span className="vv-mono-badge">{formatDuration(elapsedSeconds)}</span>
              </div>
              <p className="vv-turn-body">
                {liveInterimOnly || 'Listening for speech...'}
              </p>
            </article>
          )}
        </div>
      </aside>

      {/* Output Preferences Modal / Bottom Sheet */}
      {isPrefsOpen && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsPrefsOpen(false);
          }}
        >
          <section
            className="prefs-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prefs-title"
          >
            <div className="prefs-header">
              <h2 id="prefs-title">Customize Output</h2>
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setIsPrefsOpen(false)}
                aria-label="Close customize output"
              >
                ×
              </button>
            </div>

            <div className="prefs-group">
              <span className="prefs-label">Answer Mode</span>
              <div className="chip-row">
                <button
                  type="button"
                  className={`pref-chip ${outputPrefs.candidateMode ? 'active' : ''}`}
                  onClick={() => setOutputPrefs((p) => ({ ...p, candidateMode: true }))}
                >
                  Candidate POV (1st person)
                </button>
                <button
                  type="button"
                  className={`pref-chip ${!outputPrefs.candidateMode ? 'active' : ''}`}
                  onClick={() => setOutputPrefs((p) => ({ ...p, candidateMode: false }))}
                >
                  General Assistant
                </button>
              </div>
            </div>

            {outputPrefs.candidateMode && (
              <div className="prefs-group">
                <label className="prefs-label" htmlFor="candidate-profile-input">
                  Candidate Resume Context
                </label>
                <textarea
                  id="candidate-profile-input"
                  className="prefs-textarea"
                  rows={5}
                  maxLength={2500}
                  value={outputPrefs.candidateProfile}
                  onChange={(e) =>
                    setOutputPrefs((p) => ({ ...p, candidateProfile: e.target.value }))
                  }
                  placeholder="Paste your resume summary here..."
                />
              </div>
            )}

            <div className="prefs-group">
              <span className="prefs-label">Response Format</span>
              <div className="chip-row">
                {FORMAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`pref-chip ${outputPrefs.format === opt.id ? 'active' : ''}`}
                    onClick={() => setOutputPrefs((p) => ({ ...p, format: opt.id }))}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="prefs-group">
              <span className="prefs-label">Tone</span>
              <div className="chip-row">
                {TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`pref-chip ${outputPrefs.tone === opt.id ? 'active' : ''}`}
                    onClick={() => setOutputPrefs((p) => ({ ...p, tone: opt.id }))}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="prefs-group">
              <label className="prefs-label" htmlFor="custom-instructions-input">
                Custom Instructions
              </label>
              <textarea
                id="custom-instructions-input"
                className="prefs-textarea"
                rows={3}
                maxLength={500}
                value={outputPrefs.customInstructions}
                onChange={(e) =>
                  setOutputPrefs((p) => ({ ...p, customInstructions: e.target.value }))
                }
                placeholder="e.g. Answer in a warm human tone as Manohar Bhudeti, or format as a table..."
              />
            </div>

            <div className="prefs-footer">
              <button
                type="button"
                className="prefs-reset-btn"
                onClick={() => setOutputPrefs(DEFAULT_PREFS)}
              >
                Reset
              </button>
              <button
                type="button"
                className="prefs-done-btn"
                onClick={() => setIsPrefsOpen(false)}
              >
                Done
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
