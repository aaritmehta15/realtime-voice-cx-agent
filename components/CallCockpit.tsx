'use client';

import { useState, useEffect, useRef } from 'react';
import { Phone, PhoneOff, Sparkles, AlertCircle, Clock } from 'lucide-react';
import AudioVisualizer from './AudioVisualizer';
import TranscriptStream from './TranscriptStream';
import SampleInquiries from './SampleInquiries';
import PostCallModal from './PostCallModal';
import { CallTranscriptTurn, StructuredCallSummary } from '@/lib/types';
import {
  ExtendedCustomerAccount,
  getActiveCustomer,
  getCustomerPersonalizedGreeting
} from '@/lib/customerAccounts';
import { addTelemetryRecord } from '@/lib/telemetryStore';
import { fetchSpeech, isPlaybackEcho, listenToCaller, selectFallbackVoice } from '@/lib/callAudio';

type CallState = 'idle' | 'listening' | 'thinking' | 'speaking';

export default function CallCockpit() {
  const [isCallActive, setIsCallActive] = useState(false);
  const [callState, setCallState] = useState<CallState>('idle');
  const [duration, setDuration] = useState(0);
  const [transcript, setTranscript] = useState<CallTranscriptTurn[]>([]);
  const [interimText, setInterimText] = useState('');
  const [summary, setSummary] = useState<StructuredCallSummary | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [micAvailable, setMicAvailable] = useState<boolean | null>(null);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [activeCustomer, setActiveCustomer] = useState(getActiveCustomer);

  const session = useRef(0);
  const caller = useRef<ExtendedCustomerAccount>(activeCustomer);
  const transcriptRef = useRef<CallTranscriptTurn[]>([]);
  const stopListening = useRef<(() => void) | undefined>(undefined);
  const audioContext = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const turn = useRef<AbortController | null>(null);
  const playback = useRef({ text: '', until: 0 });
  const greeting = useRef<{ text: string; audio: Promise<ArrayBuffer | null> } | null>(null);

  useEffect(() => {
    const handleCustomerChange = () => setActiveCustomer(getActiveCustomer());
    window.addEventListener('aura:customer-changed', handleCustomerChange);
    window.speechSynthesis?.getVoices();
    return () => window.removeEventListener('aura:customer-changed', handleCustomerChange);
  }, []);

  useEffect(() => {
    const text = getCustomerPersonalizedGreeting(activeCustomer);
    const controller = new AbortController();
    greeting.current = {
      text,
      audio: fetchSpeech(text, controller.signal).catch(() => null)
    };
    return () => controller.abort();
  }, [activeCustomer]);

  useEffect(() => {
    if (!isCallActive) return;
    const timer = window.setInterval(() => setDuration(d => d + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isCallActive]);

  function interrupt() {
    turn.current?.abort();
    turn.current = null;
    gain.current = null;
    playback.current.until = Math.min(playback.current.until, Date.now() + 300);
  }

  function disconnect() {
    interrupt();
    stopListening.current?.();
    stopListening.current = undefined;
    void audioContext.current?.close();
    audioContext.current = null;
  }

  useEffect(() => () => {
    session.current++;
    disconnect();
  }, []);

  function appendTurn(speaker: CallTranscriptTurn['speaker'], text: string, toolCalls?: CallTranscriptTurn['toolCalls']) {
    const entry = {
      id: 'turn-' + transcriptRef.current.length,
      speaker,
      text,
      timestamp: new Date().toLocaleTimeString('en-IN'),
      toolCalls
    };
    transcriptRef.current = [...transcriptRef.current, entry];
    setTranscript(transcriptRef.current);
  }

  async function speak(text: string, signal: AbortSignal) {
    const finish = (failed = false) => {
      if (signal.aborted) return;
      gain.current = null;
      playback.current.until = failed ? 0 : Date.now() + 350;
      turn.current = null;
      setAudioUnavailable(failed);
      setCallState('listening');
    };
    const started = () => {
      playback.current = { text, until: Infinity };
      setAudioUnavailable(false);
      setCallState('speaking');
    };

    try {
      const ctx = audioContext.current;
      if (!ctx) throw new Error('Web Audio unavailable');
      const preload = greeting.current;
      const bytes = preload?.text === text
        ? (await preload.audio)?.slice(0)
        : await fetchSpeech(text, signal);
      if (!bytes) {
        if (greeting.current === preload) greeting.current = null;
        throw new Error('Greeting unavailable');
      }
      if (signal.aborted) return;
      const buffer = await ctx.decodeAudioData(bytes);
      if (signal.aborted) return;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      gain.current = ctx.createGain();
      source.connect(gain.current).connect(ctx.destination);
      source.onended = () => finish();
      source.start();
      signal.addEventListener('abort', () => {
        source.onended = null;
        source.stop();
        source.disconnect();
      }, { once: true });
      started();
    } catch {
      if (signal.aborted) return;
      const synth = window.speechSynthesis;
      const voice = synth && selectFallbackVoice(synth.getVoices());
      if (!voice) return finish(true);

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.onend = () => finish();
      utterance.onerror = () => finish(true);
      signal.addEventListener('abort', () => synth.cancel(), { once: true });
      started();
      try {
        synth.speak(utterance);
      } catch {
        finish(true);
      }
    }
  }

  async function processUserUtterance(text: string) {
    interrupt();
    const controller = new AbortController();
    turn.current = controller;
    const { signal } = controller;
    setInterimText('');
    setCallState('thinking');
    appendTurn('customer', text);
    const messages = transcriptRef.current.map(entry => ({
      role: entry.speaker === 'customer' ? 'user' : 'assistant',
      content: entry.text
    }));

    let reply: string;
    let toolCalls: CallTranscriptTurn['toolCalls'];
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, userMessage: text, customerProfile: caller.current }),
        signal
      });
      const data = await response.json();
      if (!data.message) throw new Error('Empty chat response');
      reply = data.message;
      toolCalls = data.toolCalls;
    } catch {
      reply = 'I experienced a brief connection delay. Could you please repeat that?';
    }
    if (signal.aborted) return;
    appendTurn('aria', reply, toolCalls);
    void speak(reply, signal);
  }

  function softenPlayback() {
    // Duck immediately on speech onset. Restore automatically on noise or echo.
    const node = gain.current;
    if (!node) return;
    const now = node.context.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setTargetAtTime(0.15, now, 0.015);
    node.gain.setTargetAtTime(1, now + 0.65, 0.05);
  }

  function handleSpeech(text: string, final: boolean) {
    if (!text) return;
    const recent = playback.current;
    if (Date.now() < recent.until && isPlaybackEcho(text, recent.text)) return;
    if (final) {
      void processUserUtterance(text);
    } else {
      interrupt();
      setCallState('listening');
      setInterimText(text);
    }
  }

  function handleStartCall(prompt?: string) {
    session.current++;
    caller.current = activeCustomer;
    playback.current = { text: '', until: 0 };
    transcriptRef.current = [];
    setIsCallActive(true);
    setCallState('thinking');
    setDuration(0);
    setInterimText('');
    setSummary(null);
    setIsSummaryOpen(false);
    setAudioUnavailable(false);
    setMicAvailable(null);

    // Unlock audio within the click gesture while recognition starts.
    try {
      const ctx = new AudioContext();
      audioContext.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          if (audioContext.current === ctx) audioContext.current = null;
        });
      }
    } catch {
      audioContext.current = null;
    }
    stopListening.current = listenToCaller(softenPlayback, handleSpeech, setMicAvailable);
    if (prompt) {
      void processUserUtterance(prompt);
      return;
    }

    const text = getCustomerPersonalizedGreeting(caller.current);
    appendTurn('aria', text);
    turn.current = new AbortController();
    void speak(text, turn.current.signal);
  }

  async function handleEndCall() {
    const call = session.current;
    const customerName = caller.current.name;
    const snap = transcriptRef.current;
    disconnect();
    setIsCallActive(false);
    setCallState('idle');
    setInterimText('');
    if (!snap.some(entry => entry.speaker === 'customer')) return;

    try {
      const response = await fetch('/api/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: snap, durationSeconds: duration }),
      });
      const data = await response.json();
      if (data.summary) {
        addTelemetryRecord({ durationSeconds: duration, customerName, transcript: snap, summary: data.summary });
        if (session.current === call) {
          setSummary(data.summary);
          setIsSummaryOpen(true);
        }
      }
    } catch (err) {
      console.error('[Summary] error:', err);
    }
  }

  // ── Format helper ─────────────────────────────────────────────────────────
  const fmt = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  // ═══════════════════════════════════════════════════════════════════════════
  //  RENDER
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <div>
      {/* ── Main Voice Interaction Center ───────────────────────────────────── */}
      <div className="enterprise-card" style={{ maxWidth: '860px', margin: '0 auto', padding: '28px 24px' }}>

        {/* Console Header: Agent Profile + Status Pill */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
          paddingBottom: '16px',
          borderBottom: '1px solid var(--border-subtle)',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          {/* Agent Identity */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-default)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--brand-light)'
            }}>
              <Sparkles size={20} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF' }}>Aria</span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--brand-subtle)',
                  color: 'var(--brand-light)',
                  border: '1px solid var(--brand-border)'
                }}>
                  en-IN Voice Persona
                </span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                AI Customer Experience Specialist • Aura Skincare
              </div>
            </div>
          </div>

          {/* Status Badge & Call Timer */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: 'var(--radius-sm)',
              background: callState === 'listening' ? 'rgba(37, 99, 235, 0.16)'
                : callState === 'thinking' ? 'rgba(245, 158, 11, 0.14)'
                : callState === 'speaking' ? 'rgba(56, 189, 248, 0.14)'
                : 'var(--bg-surface-elevated)',
              border: `1px solid ${callState === 'listening' ? '#3B82F6'
                : callState === 'thinking' ? 'rgba(245, 158, 11, 0.4)'
                : callState === 'speaking' ? '#38BDF8'
                : 'var(--border-default)'}`,
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 600,
            }}>
              <span
                className={isCallActive ? 'animate-pulse-dot' : ''}
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: callState === 'listening' ? '#3B82F6'
                    : callState === 'thinking' ? '#F59E0B'
                    : callState === 'speaking' ? '#38BDF8'
                    : 'var(--text-muted)',
                }}
              />
              <span style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {callState === 'idle' && 'Ready to Connect'}
                {callState === 'listening' && 'Listening to Customer'}
                {callState === 'thinking' && 'Preparing reply'}
                {callState === 'speaking' && 'Aria Speaking'}
              </span>
            </div>

            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-inset)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: '12px',
              fontWeight: 600,
              color: isCallActive ? 'var(--brand-light)' : 'var(--text-muted)'
            }}>
              <Clock size={12} />
              <span>{fmt(duration)}</span>
            </div>
          </div>
        </div>

        {/* Audio Visualizer */}
        <AudioVisualizer state={callState} />

        {isCallActive && (
          <p role="status" style={{ textAlign: 'center', marginTop: '16px', color: '#93C5FD', fontSize: '13px' }}>
            {audioUnavailable && 'Voice unavailable. Read Aria’s reply in the transcript. '}
            {micAvailable === true && 'Speak at any time to interrupt Aria.'}
          </p>
        )}

        {/* Primary Controls */}
        <div style={{
          marginTop: '20px',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '14px',
          flexWrap: 'wrap'
        }}>
          {!isCallActive ? (
            <button
              id="start-call-btn"
              type="button"
              onClick={() => handleStartCall()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                padding: '14px 36px',
                borderRadius: 'var(--radius-sm)',
                background: '#2563EB',
                color: '#FFFFFF',
                fontSize: '15px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease',
                boxShadow: 'var(--shadow-md)'
              }}
            >
              <Phone size={18} />
              <span>Start Voice Conversation</span>
            </button>
          ) : (
            <button
              id="end-call-btn"
              type="button"
              onClick={handleEndCall}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 28px',
                borderRadius: 'var(--radius-sm)',
                background: '#DC2626',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                transition: 'opacity 0.15s ease',
                boxShadow: '0 2px 8px rgba(220, 38, 38, 0.4)'
              }}
            >
              <PhoneOff size={16} />
              <span>Stop / End Call</span>
            </button>
          )}

          {summary && !isCallActive && (
            <button
              onClick={() => setIsSummaryOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 22px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-elevated)',
                border: '1px solid #3B82F6',
                color: '#93C5FD',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Sparkles size={15} color="#38BDF8" />
              <span>View Call Summary (JSON)</span>
            </button>
          )}
        </div>

        {/* Microphone Warning */}
        {isCallActive && micAvailable === false && (
          <div style={{
            marginTop: '16px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            color: '#F87171',
            fontSize: '12px'
          }}>
            <AlertCircle size={14} />
            <span>Voice input unavailable. Check browser support and microphone access, or select an inquiry below.</span>
          </div>
        )}
      </div>

      {/* ── Transcript Stream (Placed directly under console so it is visible together) ── */}
      <TranscriptStream
        transcript={transcript}
        interimUserText={interimText}
        isThinking={callState === 'thinking'}
      />

      {/* ── Sample Orders & Suggested Inquiries Helper ──────────────────────── */}
      <div style={{ marginTop: '24px' }}>
        <SampleInquiries
          onSelectScenario={(prompt) => {
            if (isCallActive) void processUserUtterance(prompt);
            else handleStartCall(prompt);
          }}
        />
      </div>

      {/* Post-Call Summary Modal */}
      <PostCallModal
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        summary={summary}
        transcript={transcript}
      />
    </div>
  );
}
