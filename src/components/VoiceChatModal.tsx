import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, VolumeX, X, Sparkles, AlertCircle } from 'lucide-react';
import type { ProviderId, StudyDocument } from '../types';

interface VoiceChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  documents: StudyDocument[];
  selectedProvider: ProviderId;
  onAsk: (question: string, overrideProvider?: ProviderId) => Promise<void>;
  lastAnswer?: string;
  isAsking: boolean;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: (event: { results: Array<{ 0: { transcript: string } }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance;
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export function VoiceChatModal({
  isOpen,
  onClose,
  documents,
  selectedProvider,
  onAsk,
  lastAnswer,
  isAsking,
}: VoiceChatModalProps) {
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [conversation, setConversation] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const hasSpokenLastRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setIsListening(false);
      setIsSpeaking(false);
      setTranscript('');
      setVoiceError(null);
    } else {
      if (conversation.length === 0 && lastAnswer) {
        setConversation([{ role: 'assistant', text: lastAnswer }]);
        speakText(lastAnswer);
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (lastAnswer && lastAnswer !== hasSpokenLastRef.current && isOpen) {
      hasSpokenLastRef.current = lastAnswer;
      setConversation((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant' && last.text === lastAnswer) return prev;
        return [...prev, { role: 'assistant', text: lastAnswer }];
      });
      speakText(lastAnswer);
    }
  }, [lastAnswer, isOpen]);

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/\[\d+\]/g, '').trim();
    if (!clean) return;
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.rate = 1.0;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  };

  const startListening = () => {
    setVoiceError(null);
    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      setVoiceError('Speech recognition is not supported in this browser. You can type or use your device microphone.');
      return;
    }

    try {
      stopSpeaking();
      const recognition = new SpeechRecognitionAPI();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        const text = event.results[0][0].transcript;
        setTranscript(text);
      };

      recognition.onerror = (event) => {
        setVoiceError(`Microphone error: ${event.error}. Please check permissions.`);
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not start speech recognition.';
      setVoiceError(msg);
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsListening(false);
  };

  const handleSendTranscript = async () => {
    const text = transcript.trim();
    if (!text || isAsking) return;
    stopListening();
    setTranscript('');
    setConversation((prev) => [...prev, { role: 'user', text }]);

    const enabledDocs = documents.filter((d) => d.enabled);
    if (enabledDocs.length === 0) {
      setVoiceError('Select at least one document in your notes list so the AI can answer verbally.');
      return;
    }

    try {
      await onAsk(text, selectedProvider);
    } catch {
      setVoiceError('Failed to get an AI answer. Please retry.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Voice Chat"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-2xl animate-fade-up">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-spruce text-white shadow-sm">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">AI Voice Chat</h2>
              <p className="text-xs text-ink-muted">Speak questions &amp; receive verbal study answers</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice chat"
            className="rounded-lg border border-line bg-surface-subtle p-2 text-ink-secondary hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Conversation View */}
        <div className="my-4 max-h-[280px] min-h-[160px] space-y-3 overflow-y-auto pr-1 text-sm">
          {conversation.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-muted">
              Tap the microphone and ask a question about your notes...
            </div>
          ) : (
            conversation.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <span className="mb-0.5 font-mono text-[10px] text-ink-muted">
                  {msg.role === 'user' ? 'You' : 'StudySage AI'}
                </span>
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-spruce text-white'
                      : 'border border-line bg-surface-subtle text-ink'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))
          )}
          {isAsking && (
            <div className="flex items-center gap-2 text-xs text-spruce">
              <Sparkles className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Synthesizing verbal answer from your notes...</span>
            </div>
          )}
        </div>

        {/* Live Transcript Input */}
        <div className="space-y-3">
          <div className="relative">
            <input
              type="text"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSendTranscript();
              }}
              placeholder={isListening ? 'Listening to your voice...' : 'Type or speak your question...'}
              className="w-full rounded-xl border border-line bg-surface-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
            />
          </div>

          {voiceError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{voiceError}</span>
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              {isListening ? (
                <button
                  type="button"
                  onClick={stopListening}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white shadow-md animate-pulse hover:bg-red-800"
                >
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                  <span>Stop Listening</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startListening}
                  disabled={isAsking}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-spruce px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-spruce-hover disabled:opacity-60"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span>Start Speaking</span>
                </button>
              )}

              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink"
                >
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mute Voice</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSendTranscript()}
                disabled={!transcript.trim() || isAsking}
                className="inline-flex items-center gap-1.5 rounded-xl bg-spruce px-4 py-2 text-xs font-medium text-white hover:bg-spruce-hover disabled:opacity-50"
              >
                <span>Ask AI</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
