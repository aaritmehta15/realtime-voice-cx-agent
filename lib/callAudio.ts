// Web Speech exposes names and locales but no gender metadata. Never leave the
// voice unset, since that lets the OS choose a different default mid-call.
export function selectFallbackVoice(voices: SpeechSynthesisVoice[]) {
  const names = ['neerja', 'heera', 'veena', 'raveena', 'zira', 'samantha', 'hazel', 'susan', 'aria', 'jenny'];
  const english = voices.filter(voice => /^en[-_]/i.test(voice.lang));
  for (const name of names) {
    const match = english.find(voice => new RegExp(`\\b${name}(?:neural)?\\b`, 'i').test(voice.name));
    if (match) return match;
  }
  return english.find(voice => /\bfemale\b/i.test(voice.name));
}

function speechWords(text: string) {
  return text.toLowerCase().replace(/\bo[- ]?r[- ]?d\b/g, 'order')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function isPlaybackEcho(input: string, playback: string) {
  const words = speechWords(input);
  if (!words || /^(stop|wait|pause|hold on|excuse me)\b/.test(words) || words === 'no') return false;
  return (' ' + speechWords(playback) + ' ').includes(' ' + words + ' ');
}

export async function fetchSpeech(text: string, signal: AbortSignal) {
  const response = await fetch(`/api/tts?text=${encodeURIComponent(text)}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(4800)])
  });
  if (!response.ok) throw new Error('Speech request failed');
  return response.arrayBuffer();
}

type RecognitionResultEvent = {
  resultIndex: number;
  results: SpeechRecognitionResultList;
};

// Each call owns one recognizer. Keeping it running through playback preserves
// the first words of an interruption and removes the microphone restart delay.
export function listenToCaller(
  onSpeechStart: () => void,
  onResult: (text: string, final: boolean) => void,
  onAvailable: (available: boolean) => void
) {
  const browser = window as any;
  const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
  if (!Recognition) {
    onAvailable(false);
    return;
  }

  const recognition = new Recognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-IN';
  let closed = false;
  let restart: number | undefined;

  recognition.onstart = () => {
    if (!closed) onAvailable(true);
  };
  recognition.onspeechstart = () => {
    if (!closed) onSpeechStart();
  };
  recognition.onresult = (event: RecognitionResultEvent) => {
    if (closed) return;
    const final: string[] = [];
    const interim: string[] = [];
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      (result.isFinal ? final : interim).push(result[0].transcript);
    }
    if (final.length) {
      onResult(final.join(' ').trim(), true);
    } else if (interim.length) {
      onResult(interim.join(' ').trim(), false);
    }
  };
  recognition.onerror = (event: { error: string }) => {
    if (closed || event.error === 'no-speech' || event.error === 'aborted') return;
    onAvailable(false);
    if (event.error !== 'network') closed = true;
  };
  function start() {
    if (closed) return;
    try {
      recognition.start();
    } catch {
      onAvailable(false);
    }
  }
  recognition.onend = () => {
    if (!closed) restart = window.setTimeout(start, 250);
  };
  start();
  return () => {
    closed = true;
    window.clearTimeout(restart);
    recognition.abort();
  };
}
