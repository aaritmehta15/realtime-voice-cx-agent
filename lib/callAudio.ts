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

const digits: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9'
};

function speechWords(text: string): string[] {
  return text.toLowerCase()
    .replace(/\bi['’]m\b/g, 'i am')
    .replace(/\ba+rya\b/g, 'aria')
    .replace(/\bpreeya\b/g, 'priya')
    .replace(/\bskin care\b/g, 'skincare')
    .replace(/\bblue dart\b/g, 'bluedart')
    .replace(/\b(?:order\s+)?o[- ]?r[- ]?d\b/g, 'order')
    .replace(/(\d)\s*(ml|milliliters?|millilitres?)\b/g, '$1 ml')
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, word => digits[word])
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

// The recognizer may start in the middle of a sentence and mishear or skip
// words. Find the edit distance to the closest span of the spoken reply.
function matchesPlayback(words: string[], spoken: string[]) {
  if (!words.length || !spoken.length) return false;
  const allowedErrors = Math.floor(words.length / 3);
  let distances = new Array<number>(spoken.length + 1).fill(0);
  for (const word of words) {
    const next = [distances[0] + 1];
    for (let i = 0; i < spoken.length; i++) {
      next.push(word === spoken[i] ? distances[i] :
        1 + Math.min(next[i], distances[i], distances[i + 1]));
    }
    distances = next;
  }
  return Math.min(...distances) <= allowedErrors;
}

const interruption = /^(stop|wait|pause|hold on|excuse me|no|actually)\b/i;

export function isPlaybackEcho(input: string, playback: string) {
  const words = speechWords(input);
  if (words.length <= 2 && interruption.test(input)) return false;
  const spoken = speechWords(playback);
  // A new command or order number can share most of its words with the reply.
  if (words.some(word => /^(cancel|track|return|refund|stop|wait|pause|no|not|never|don|\d{3,})$/.test(word)
    && !spoken.includes(word))) return false;
  return matchesPlayback(words, spoken);
}

// Keep the previous reply briefly too. Recognition can deliver its final text
// after playback ends, even after the next turn has already started.
export class PlaybackHistory {
  private replies: { text: string; ended: number }[] = [];

  start(text: string) {
    this.end();
    this.replies.unshift({ text, ended: Infinity });
    this.replies.length = Math.min(this.replies.length, 2);
  }

  end() {
    const current = this.replies[0];
    if (current?.ended === Infinity) current.ended = Date.now();
  }

  callerText(text: string, final: boolean) {
    const now = Date.now();
    const recent = this.replies.filter(reply => now - reply.ended < 2500);
    if (!recent.length) return text;

    // A single recognition result can contain the tail of Aria's sentence
    // followed by the caller talking over it. Keep the new request intact.
    const command = /\s+(?=(stop|wait|hold on|actually|please|can you|i want|where is my|track my|cancel my|don['’]?t|do not)\b)/gi;
    for (const match of text.matchAll(command)) {
      const prefix = text.slice(0, match.index);
      if (speechWords(prefix).length < 3 || /\b(no|not|never|don['’]?t)\b/i.test(prefix)) continue;
      const request = text.slice(match.index).trim();
      if (recent.some(reply => isPlaybackEcho(prefix, reply.text) && !isPlaybackEcho(request, reply.text)
        && !isPlaybackEcho(text, reply.text))) {
        return request;
      }
    }

    const short = speechWords(text).length === 1;
    if (short && !final && !interruption.test(text) && recent[0].ended === Infinity) return '';
    const echo = recent.some(reply =>
      (!short || now - reply.ended < 400) && isPlaybackEcho(text, reply.text)
    );
    return echo ? '' : text;
  }
}

export async function fetchSpeech(text: string, signal: AbortSignal) {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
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
  let microphone: MediaStreamTrack | undefined;
  let confirmed = '';
  let networkFailures = 0;

  function releaseMicrophone() {
    microphone?.stop();
    microphone = undefined;
  }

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
    networkFailures = 0;
    // One event can finalize the start of a sentence while the rest is
    // still provisional. Never act on that prefix in isolation.
    confirmed = [confirmed, ...final].join(' ').trim();
    if (interim.length) {
      onResult([confirmed, ...interim].join(' ').trim(), false);
    } else if (confirmed) {
      onResult(confirmed, true);
      confirmed = '';
    }
  };
  recognition.onerror = (event: { error: string }) => {
    if (closed || event.error === 'no-speech' || event.error === 'aborted') return;
    onAvailable(false);
    if (event.error === 'network') networkFailures++;
    if (event.error !== 'network' || networkFailures >= 4) {
      closed = true;
      releaseMicrophone();
    }
  };
  function start() {
    if (closed) return;
    try {
      if (microphone) recognition.start(microphone);
      else recognition.start();
    } catch {
      // Older implementations only accept the zero-argument form.
      if (microphone) {
        releaseMicrophone();
        start();
      } else {
        onAvailable(false);
      }
    }
  }
  recognition.onend = () => {
    confirmed = '';
    if (!closed) restart = window.setTimeout(start, 250 * 2 ** networkFailures);
  };
  async function openMicrophone() {
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
        });
        microphone = stream.getAudioTracks()[0];
        if (closed) return releaseMicrophone();

        // Prefer cancellation of local speaker output where the browser
        // distinguishes it from remote WebRTC audio.
        const modes = microphone?.getCapabilities?.().echoCancellation;
        if (modes?.some(mode => String(mode) === 'all')) {
          await microphone.applyConstraints({
            ...microphone.getConstraints(),
            echoCancellation: 'all'
          }).catch(() => { /* Keep the original echo-cancelled track. */ });
        }
      } catch {
        if (!closed) onAvailable(false);
        releaseMicrophone();
        return;
      }
    }
    start();
  }
  void openMicrophone();
  return () => {
    closed = true;
    window.clearTimeout(restart);
    releaseMicrophone();
    recognition.abort();
  };
}
