import { useCallback, useEffect, useRef, useState } from 'react';

const SILENCE_AUTO_SEND_MS = 3000;
const MAX_TRANSCRIPT_SEGMENTS = 200;
const MIN_AUTO_SEND_CHARS = 6;

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function formatMMSS(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function useSpeechRecognition({ onFinalTranscript, autoSendOnSilence = true }) {
  const [isSupported, setIsSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [liveInterimOnly, setLiveInterimOnly] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcriptSegments, setTranscriptSegments] = useState([]);
  const [notice, setNotice] = useState(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const recognitionRef = useRef(null);
  const shouldKeepListeningRef = useRef(false);
  const discardOnStopRef = useRef(false);
  const restartTimerRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const restartFailuresRef = useRef(0);
  const pendingFinalRef = useRef('');
  const latestInterimRef = useRef('');
  const lastLiveTextRef = useRef('');
  const sessionFlushedIndexRef = useRef(0);
  const lastSeenResultsLengthRef = useRef(0);
  const sessionStartMsRef = useRef(0);
  const onFinalRef = useRef(onFinalTranscript);
  const autoSendSilenceRef = useRef(autoSendOnSilence);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    autoSendSilenceRef.current = autoSendOnSilence;
  }, [autoSendOnSilence]);

  useEffect(() => {
    if (!isListening) {
      setElapsedSeconds(0);
      return;
    }

    const startedAt = sessionStartMsRef.current || Date.now();
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    let wakeLock = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock is optional and unsupported in some browsers
      }
    };
    requestWakeLock();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && shouldKeepListeningRef.current) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLock) {
        wakeLock.release().catch(() => {});
        wakeLock = null;
      }
    };
  }, [isListening]);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const appendSegment = useCallback((text) => {
    const clean = text.trim();
    if (!clean) return;
    const secs = sessionStartMsRef.current
      ? Math.max(0, Math.floor((Date.now() - sessionStartMsRef.current) / 1000))
      : 0;
    setTranscriptSegments((prev) => [
      ...prev.slice(-(MAX_TRANSCRIPT_SEGMENTS - 1)),
      {
        id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: formatMMSS(secs),
        text: clean,
      },
    ]);
  }, []);

  const flushUtterance = useCallback(
    ({ resetSessionBuffer = false } = {}) => {
      clearSilenceTimer();
      const combined = [pendingFinalRef.current, latestInterimRef.current]
        .filter(Boolean)
        .join(' ')
        .trim();

      if (latestInterimRef.current.trim() && !discardOnStopRef.current) {
        appendSegment(latestInterimRef.current);
      }

      pendingFinalRef.current = '';
      latestInterimRef.current = '';
      lastLiveTextRef.current = '';
      setInterimTranscript('');
      setLiveInterimOnly('');

      if (resetSessionBuffer) {
        sessionFlushedIndexRef.current = lastSeenResultsLengthRef.current;
      }

      if (combined && !discardOnStopRef.current) {
        onFinalRef.current?.(combined);
      }

      if (!shouldKeepListeningRef.current) {
        discardOnStopRef.current = false;
      }
    },
    [appendSegment, clearSilenceTimer]
  );

  const scheduleSilenceAutoSend = useCallback(() => {
    clearSilenceTimer();
    if (!autoSendSilenceRef.current || !shouldKeepListeningRef.current) return;

    silenceTimerRef.current = window.setTimeout(() => {
      silenceTimerRef.current = null;
      if (!shouldKeepListeningRef.current || !autoSendSilenceRef.current) return;

      const combined = [pendingFinalRef.current, latestInterimRef.current]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (!combined) return;

      // Ignore tiny 1-word filler sounds like "uh" or "ok" during long live sessions.
      const wordCount = combined.split(/\s+/).filter(Boolean).length;
      if (combined.length < MIN_AUTO_SEND_CHARS && wordCount < 2) {
        pendingFinalRef.current = '';
        latestInterimRef.current = '';
        lastLiveTextRef.current = '';
        setInterimTranscript('');
        setLiveInterimOnly('');
        sessionFlushedIndexRef.current = lastSeenResultsLengthRef.current;
        return;
      }

      flushUtterance({ resetSessionBuffer: true });

      // Reset the underlying SpeechRecognition buffer cleanly while staying active.
      if (recognitionRef.current && shouldKeepListeningRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors during cycle reset
        }
      }
    }, SILENCE_AUTO_SEND_MS);
  }, [clearSilenceTimer, flushUtterance]);

  useEffect(() => {
    const supported = Boolean(getSpeechRecognitionCtor());
    setIsSupported(supported);
    if (!supported) {
      setNotice(
        'Voice input is unavailable in this browser. Type your question below anytime.'
      );
    }

    return () => {
      shouldKeepListeningRef.current = false;
      discardOnStopRef.current = true;
      clearRestartTimer();
      clearSilenceTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, [clearRestartTimer, clearSilenceTimer]);

  const launchRecognitionSession = useCallback(() => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor || !shouldKeepListeningRef.current) {
      setIsListening(false);
      return;
    }

    sessionFlushedIndexRef.current = 0;
    lastSeenResultsLengthRef.current = 0;

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = navigator.language || 'en-US';

      recognition.onstart = () => {
        restartFailuresRef.current = 0;
        setIsListening(true);
        setPermissionDenied(false);
      };

      recognition.onresult = (event) => {
        lastSeenResultsLengthRef.current = event.results.length;
        const startIdx = Math.max(event.resultIndex, sessionFlushedIndexRef.current);

        let interim = '';
        let finalChunk = '';

        for (let i = startIdx; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            finalChunk = `${finalChunk} ${result[0]?.transcript || ''}`.trim();
          }
        }

        for (let i = sessionFlushedIndexRef.current; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result.isFinal) {
            interim = `${interim} ${result[0]?.transcript || ''}`.trim();
          }
        }

        if (finalChunk) {
          pendingFinalRef.current = `${pendingFinalRef.current} ${finalChunk}`.trim();
          appendSegment(finalChunk);
        }
        latestInterimRef.current = interim;
        setLiveInterimOnly(interim);

        const fullLive = [pendingFinalRef.current, interim].filter(Boolean).join(' ').trim();
        setInterimTranscript(fullLive);

        if (fullLive && fullLive !== lastLiveTextRef.current) {
          lastLiveTextRef.current = fullLive;
          scheduleSilenceAutoSend();
        } else if (!fullLive) {
          lastLiveTextRef.current = '';
          clearSilenceTimer();
        }
      };

      recognition.onerror = (event) => {
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          shouldKeepListeningRef.current = false;
          clearSilenceTimer();
          setPermissionDenied(true);
          setNotice(
            'Microphone access was denied. Enable mic permission in browser settings or type below.'
          );
        } else if (code === 'audio-capture') {
          shouldKeepListeningRef.current = false;
          clearSilenceTimer();
          setNotice('No microphone was found. You can still type your question below.');
        } else if (code === 'network') {
          shouldKeepListeningRef.current = false;
          clearSilenceTimer();
          setNotice('Speech recognition needs an internet connection. Try typing below.');
        } else if (code === 'no-speech' || code === 'aborted') {
          // Keep session alive when browser pauses on silence until user turns mic off.
        } else if (!shouldKeepListeningRef.current) {
          setNotice('Voice capture stopped unexpectedly. You can type below or try again.');
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        sessionFlushedIndexRef.current = 0;
        lastSeenResultsLengthRef.current = 0;

        if (latestInterimRef.current) {
          const trailing = latestInterimRef.current.trim();
          pendingFinalRef.current = `${pendingFinalRef.current} ${trailing}`.trim();
          if (shouldKeepListeningRef.current && trailing) {
            appendSegment(trailing);
          }
          latestInterimRef.current = '';
          setLiveInterimOnly('');
        }

        if (shouldKeepListeningRef.current) {
          if (
            (pendingFinalRef.current.trim() || latestInterimRef.current.trim()) &&
            !silenceTimerRef.current
          ) {
            scheduleSilenceAutoSend();
          }

          clearRestartTimer();
          restartTimerRef.current = window.setTimeout(() => {
            if (shouldKeepListeningRef.current) {
              launchRecognitionSession();
            }
          }, 100);
          return;
        }

        setIsListening(false);
        flushUtterance();
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      restartFailuresRef.current += 1;
      if (shouldKeepListeningRef.current && restartFailuresRef.current <= 8) {
        const backoffMs = Math.min(250 * 2 ** (restartFailuresRef.current - 1), 3000);
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (shouldKeepListeningRef.current) {
            launchRecognitionSession();
          }
        }, backoffMs);
        return;
      }

      shouldKeepListeningRef.current = false;
      setIsListening(false);
      flushUtterance();
      setNotice(
        'Could not continue voice recognition in this browser. Type your question below.'
      );
    }
  }, [appendSegment, clearRestartTimer, clearSilenceTimer, flushUtterance, scheduleSilenceAutoSend]);

  const stopListening = useCallback(
    ({ discard = false } = {}) => {
      shouldKeepListeningRef.current = false;
      discardOnStopRef.current = discard;
      clearRestartTimer();
      clearSilenceTimer();

      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          recognitionRef.current = null;
          setIsListening(false);
          flushUtterance();
        }
      } else {
        setIsListening(false);
        flushUtterance();
      }
    },
    [clearRestartTimer, clearSilenceTimer, flushUtterance]
  );

  const startListening = useCallback(() => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      setIsSupported(false);
      setNotice(
        'Voice input is unavailable in this browser. Type your question below anytime.'
      );
      return;
    }

    if (isListening || shouldKeepListeningRef.current) {
      stopListening();
      return;
    }

    setNotice(null);
    setInterimTranscript('');
    setLiveInterimOnly('');
    pendingFinalRef.current = '';
    latestInterimRef.current = '';
    lastLiveTextRef.current = '';
    discardOnStopRef.current = false;
    restartFailuresRef.current = 0;
    if (!sessionStartMsRef.current) {
      sessionStartMsRef.current = Date.now();
    }
    shouldKeepListeningRef.current = true;
    setIsListening(true);

    launchRecognitionSession();
  }, [isListening, launchRecognitionSession, stopListening]);

  const clearTranscript = useCallback(() => {
    setTranscriptSegments([]);
    sessionStartMsRef.current = isListening ? Date.now() : 0;
  }, [isListening]);

  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const showFallbackNotice = useCallback(() => {
    if (permissionDenied) {
      setNotice(
        'Microphone access was denied. Enable mic permission in browser settings or type below.'
      );
    } else if (!isSupported) {
      setNotice(
        'Voice input is unavailable in this browser. Type your question below anytime.'
      );
    }
  }, [isSupported, permissionDenied]);

  return {
    isSupported,
    isListening,
    interimTranscript,
    liveInterimOnly,
    elapsedSeconds,
    transcriptSegments,
    notice,
    permissionDenied,
    startListening,
    stopListening,
    clearTranscript,
    dismissNotice,
    showFallbackNotice,
  };
}
