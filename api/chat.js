const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FALLBACK_MODELS = ['gemini-3-flash-preview', 'gemini-3.8-flash'];
const MAX_HISTORY_MESSAGES = 16;
const FALLBACK_CONNECT_TIMEOUT_MS = 3500;

const BASE_SYSTEM_PROMPT =
  'You are a fast, helpful AI assistant in a mobile-first chat app. ' +
  'Respond strictly in clear, concise text formatted with clean Markdown (bold, lists, and code blocks when helpful). ' +
  'Get straight to the answer so it reads cleanly on a phone screen.';

const CANDIDATE_SYSTEM_PROMPT =
  'You ARE the interviewing candidate speaking live to an interviewer. ' +
  'Answer every question strictly in the first person ("I", "my", "we") with a warm, grounded, genuinely human spoken voice — ' +
  'use natural contractions (I\'m, I\'ve, didn\'t), conversational pacing, and honest engineering reflection rather than robotic buzzwords. ' +
  'Base your answers strictly on the candidate resume/profile below; never invent fake metrics, employers, or skills not present. ' +
  'Keep answers speakable and focused (about 3 to 5 natural sentences, or short talking points if complex) unless asked for more detail.';

const FORMAT_DIRECTIVES = {
  balanced: '',
  bullets: 'Format every reply as crisp, scannable bullet points.',
  short: 'Keep every reply ultra-short (1 to 3 concise spoken sentences maximum).',
  steps: 'Structure your reply as clear, numbered step-by-step points.',
  code: 'Include practical technical details or short code snippets where helpful.',
};

const TONE_DIRECTIVES = {
  neutral: '',
  humane: 'Sound natural, humble, confident, and conversational—like a real human talking in an interview.',
  simple: 'Explain in very simple, clear everyday language without unnecessary jargon.',
  professional: 'Use a crisp, composed, professional interview tone.',
  friendly: 'Use a warm, approachable, conversational tone.',
};

function buildSystemInstruction(preferences) {
  const isCandidateMode = preferences?.candidateMode !== false;
  const parts = [isCandidateMode ? CANDIDATE_SYSTEM_PROMPT : BASE_SYSTEM_PROMPT];

  if (!preferences || typeof preferences !== 'object') {
    return parts.join('\n');
  }

  if (isCandidateMode && typeof preferences.candidateProfile === 'string') {
    const profile = preferences.candidateProfile.trim().slice(0, 2500);
    if (profile) {
      parts.push(`Candidate Profile / Resume:\n${profile}`);
    }
  }

  const formatRule = FORMAT_DIRECTIVES[preferences.format];
  if (formatRule) parts.push(formatRule);

  const toneRule = TONE_DIRECTIVES[preferences.tone];
  if (toneRule) parts.push(toneRule);

  if (typeof preferences.customInstructions === 'string') {
    const clean = preferences.customInstructions.trim().slice(0, 500);
    if (clean) {
      parts.push(`Additional requirement: ${clean}`);
    }
  }

  return parts.join('\n');
}

/**
 * Reads and parses a JSON request body from either a pre-parsed Vercel request
 * or a raw Node.js IncomingMessage stream (e.g. Vite dev middleware).
 */
async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function toGeminiContents(messages) {
  if (!Array.isArray(messages)) return [];

  const sanitized = messages
    .filter(
      (msg) =>
        msg &&
        (msg.role === 'user' || msg.role === 'assistant') &&
        typeof msg.content === 'string' &&
        msg.content.trim().length > 0
    )
    .slice(-MAX_HISTORY_MESSAGES);

  const firstUserIdx = sanitized.findIndex((m) => m.role === 'user');
  if (firstUserIdx === -1) return [];

  return sanitized.slice(firstUserIdx).map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));
}

function getCandidateModels() {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const envFallbacks = process.env.GEMINI_FALLBACK_MODELS
    ? process.env.GEMINI_FALLBACK_MODELS.split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : DEFAULT_FALLBACK_MODELS;

  return [...new Set([primary, ...envFallbacks])];
}

function buildGenerationConfig(model, preferences) {
  const format = preferences?.format;
  const maxOutputTokens =
    format === 'short' ? 220 : format === 'code' || format === 'steps' ? 768 : 512;

  const config = {
    temperature: preferences?.candidateMode !== false ? 0.65 : 0.5,
    maxOutputTokens,
  };

  // Minimize hidden reasoning tokens on models supporting thinkingLevel for sub-2s TTFT.
  if (model.includes('3.5-flash') || model.includes('3-flash')) {
    config.thinkingConfig = { thinkingLevel: 'MINIMAL' };
  }

  return config;
}

function isRetryableStatus(status) {
  return status === 429 || status === 503 || status === 404 || status === 500;
}

async function fetchWithTimeout(url, options, timeoutMs, parentSignal) {
  if (!timeoutMs) {
    return fetch(url, { ...options, signal: parentSignal });
  }

  const attemptController = new AbortController();
  const onParentAbort = () => attemptController.abort();
  parentSignal.addEventListener('abort', onParentAbort, { once: true });

  const timer = setTimeout(() => attemptController.abort(new Error('AttemptTimeout')), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: attemptController.signal });
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener('abort', onParentAbort);
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      Allow: 'POST, OPTIONS',
    });
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_key_here') {
    sendJson(res, 500, {
      error:
        'GEMINI_API_KEY is not configured. Add it to your .env file or Vercel Environment Variables.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  const contents = toGeminiContents(body?.messages);
  if (contents.length === 0) {
    sendJson(res, 400, { error: 'Please provide at least one user message.' });
    return;
  }

  const systemInstructionText = buildSystemInstruction(body?.preferences);
  const candidateModels = getCandidateModels();

  const abortController = new AbortController();
  const onClose = () => abortController.abort();
  req.on('close', onClose);

  try {
    let geminiRes = null;
    let activeModel = candidateModels[0];
    let lastErrorStatus = 502;
    let lastErrorDetail = '';
    let lastRetryAfter = null;

    for (let i = 0; i < candidateModels.length; i++) {
      const model = candidateModels[i];
      const hasMoreFallbacks = i < candidateModels.length - 1;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:streamGenerateContent?alt=sse`;

      try {
        const attemptRes = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: systemInstructionText }],
              },
              contents,
              generationConfig: buildGenerationConfig(model, body?.preferences),
            }),
          },
          hasMoreFallbacks ? FALLBACK_CONNECT_TIMEOUT_MS : 0,
          abortController.signal
        );

        if (attemptRes.ok && attemptRes.body) {
          geminiRes = attemptRes;
          activeModel = model;
          break;
        }

        lastErrorStatus = attemptRes.status;
        lastRetryAfter = attemptRes.headers.get('retry-after');
        try {
          const errJson = await attemptRes.json();
          lastErrorDetail = errJson?.error?.message || '';
        } catch {
          lastErrorDetail = await attemptRes.text().catch(() => '');
        }

        if (!hasMoreFallbacks || !isRetryableStatus(attemptRes.status)) {
          break;
        }
      } catch (err) {
        if (abortController.signal.aborted) {
          throw err;
        }
        lastErrorStatus = 503;
        lastErrorDetail =
          err instanceof Error && err.message === 'AttemptTimeout'
            ? `${model} timed out while responding.`
            : err instanceof Error
            ? err.message
            : 'Upstream connection error.';

        if (!hasMoreFallbacks) {
          break;
        }
      }
    }

    if (!geminiRes) {
      if (lastErrorStatus === 429) {
        sendJson(
          res,
          429,
          {
            error:
              'Rate limit reached on the free Gemini tier. Please wait a moment and try again.',
            code: 'RATE_LIMIT',
            retryAfter: lastRetryAfter || undefined,
          },
          lastRetryAfter ? { 'Retry-After': lastRetryAfter } : {}
        );
        return;
      }

      if (lastErrorStatus === 503) {
        sendJson(res, 503, {
          error:
            lastErrorDetail ||
            'All Gemini models are experiencing temporary high demand. Please tap Retry in a moment.',
          code: 'SERVICE_UNAVAILABLE',
        });
        return;
      }

      sendJson(res, lastErrorStatus >= 400 ? lastErrorStatus : 502, {
        error: lastErrorDetail || `Gemini API returned status ${lastErrorStatus}.`,
        code: 'UPSTREAM_ERROR',
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ model: activeModel })}\n\n`);

    const reader = geminiRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') return;

      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return;
      }

      if (parsed?.error) {
        res.write(
          `data: ${JSON.stringify({
            error: parsed.error.message || 'Streaming error from Gemini.',
          })}\n\n`
        );
        return;
      }

      const parts = parsed?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        const text = parts
          .filter((p) => typeof p?.text === 'string' && !p?.thought)
          .map((p) => p.text)
          .join('');
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        processLine(line);
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }

    const message =
      err instanceof Error ? err.message : 'Unexpected server error.';
    if (!res.headersSent) {
      sendJson(res, 500, { error: message, code: 'SERVER_ERROR' });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } finally {
    req.off('close', onClose);
  }
}
