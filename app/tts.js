// Offline-capable voice output for Anika (Windows SAPI, macOS say, Linux spd-say)
// plus optional OpenAI neural TTS streaming for non-realtime providers.
const { spawn } = require("node:child_process");

const TELUGU_VOWELS = {
  అ: "a",
  ఆ: "aa",
  ఇ: "i",
  ఈ: "ee",
  ఉ: "u",
  ఊ: "oo",
  ఋ: "ru",
  ఎ: "e",
  ఏ: "ae",
  ఐ: "ai",
  ఒ: "o",
  ఓ: "oh",
  ఔ: "au",
};

const TELUGU_MATRAS = {
  "\u0C3E": "aa",
  "\u0C3F": "i",
  "\u0C40": "ee",
  "\u0C41": "u",
  "\u0C42": "oo",
  "\u0C43": "ru",
  "\u0C46": "e",
  "\u0C47": "ae",
  "\u0C48": "ai",
  "\u0C4A": "o",
  "\u0C4B": "oh",
  "\u0C4C": "au",
};

const TELUGU_CONSONANTS = {
  క: "k",
  ఖ: "kh",
  గ: "g",
  ఘ: "gh",
  ఙ: "ng",
  చ: "ch",
  ఛ: "chh",
  జ: "j",
  ఝ: "jh",
  ఞ: "ny",
  ట: "t",
  ఠ: "th",
  డ: "d",
  ఢ: "dh",
  ణ: "n",
  త: "t",
  థ: "th",
  ద: "d",
  ధ: "dh",
  న: "n",
  ప: "p",
  ఫ: "ph",
  బ: "b",
  భ: "bh",
  మ: "m",
  య: "y",
  ర: "r",
  ఱ: "r",
  ల: "l",
  ళ: "l",
  వ: "v",
  శ: "sh",
  ష: "sh",
  స: "s",
  హ: "h",
};

const TELUGU_DIGITS = {
  "౦": "0",
  "౧": "1",
  "౨": "2",
  "౩": "3",
  "౪": "4",
  "౫": "5",
  "౬": "6",
  "౭": "7",
  "౮": "8",
  "౯": "9",
};

const VIRAMA = "\u0C4D";
const ANUSVARA = "\u0C02";
const VISARGA = "\u0C03";
const CHANDRABINDU = "\u0C01";

function teluguToPhonetic(text) {
  const input = String(text || "");
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (TELUGU_VOWELS[ch]) {
      out += TELUGU_VOWELS[ch];
    } else if (TELUGU_CONSONANTS[ch]) {
      const next = input[i + 1];
      out += TELUGU_CONSONANTS[ch];
      if (next === VIRAMA) {
        i++;
      } else if (TELUGU_MATRAS[next]) {
        out += TELUGU_MATRAS[next];
        i++;
      } else {
        out += "a";
      }
    } else if (TELUGU_MATRAS[ch]) {
      out += TELUGU_MATRAS[ch];
    } else if (ch === VIRAMA) {
      // Skip orphan virama.
    } else if (ch === ANUSVARA || ch === CHANDRABINDU) {
      out += "m";
    } else if (ch === VISARGA) {
      out += "h";
    } else if (TELUGU_DIGITS[ch]) {
      out += TELUGU_DIGITS[ch];
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function cleanSpeechText(text, maxChars = 500) {
  const plain = String(text || "")
    .replace(/```[\s\S]*?```/g, " code block ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " link ")
    .replace(/[*_`#>~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxChars) return plain;
  return plain.slice(0, maxChars).replace(/\s+\S*$/, "") + "…";
}

const WIN_SAPI_SCRIPT = [
  "Add-Type -AssemblyName System.Speech",
  "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "$s.Rate = 1",
  "$raw = $env:ANIKA_TTS_TEXT",
  "$phon = $env:ANIKA_TTS_PHONETIC",
  "$hasTe = $raw -match '[\\u0C00-\\u0C7F]'",
  "$te = $null",
  "if ($hasTe) { $te = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'te*' } | Select-Object -First 1 }",
  "if ($te) { $s.SelectVoice($te.VoiceInfo.Name); $s.Speak($raw) } else {",
  "  $inV = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'en-IN' } | Select-Object -First 1",
  "  if ($inV) { $s.SelectVoice($inV.VoiceInfo.Name) }",
  "  $s.Speak($phon)",
  "}",
].join("; ");

class SystemSpeaker {
  constructor({
    platform = process.platform,
    spawnImpl = spawn,
    fetchImpl = fetch,
  } = {}) {
    this.platform = platform;
    this.spawnImpl = spawnImpl;
    this.fetchImpl = fetchImpl;
    this.child = null;
    this.abort = null;
  }

  stop() {
    if (this.abort) {
      this.abort.abort();
      this.abort = null;
    }
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        // Process may have already exited.
      }
      this.child = null;
    }
  }

  async speakOpenAI(clean, { openaiKey, voiceName, onPcmChunk, signal }) {
    const res = await this.fetchImpl("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: voiceName || "marin",
        response_format: "pcm",
        input: clean,
      }),
    });
    if (!res?.ok) return false;
    const reader = res.body?.getReader?.();
    if (!reader) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length && !signal.aborted) onPcmChunk(buf.toString("base64"));
      return buf.length > 0;
    }
    let remainder = Buffer.alloc(0);
    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        const combined = remainder.length
          ? Buffer.concat([remainder, Buffer.from(value)])
          : Buffer.from(value);
        const evenLen = combined.length - (combined.length % 2);
        if (evenLen > 0) {
          onPcmChunk(combined.subarray(0, evenLen).toString("base64"));
        }
        remainder = combined.subarray(evenLen);
      }
    } finally {
      reader.releaseLock?.();
    }
    return true;
  }

  spawnNative(clean) {
    const hasTelugu = /[\u0C00-\u0C7F]/.test(clean);
    const phonetic = hasTelugu ? teluguToPhonetic(clean) : clean;
    let cmd, args, env;
    if (this.platform === "win32") {
      cmd = "powershell.exe";
      args = ["-NoProfile", "-NonInteractive", "-Command", WIN_SAPI_SCRIPT];
      env = {
        ...process.env,
        ANIKA_TTS_TEXT: clean,
        ANIKA_TTS_PHONETIC: phonetic,
      };
    } else if (this.platform === "darwin") {
      cmd = "say";
      args = [phonetic];
      env = process.env;
    } else {
      cmd = "spd-say";
      args = [phonetic];
      env = process.env;
    }
    try {
      const child = this.spawnImpl(cmd, args, {
        stdio: "ignore",
        windowsHide: true,
        env,
      });
      this.child = child;
      child?.on?.("exit", () => {
        if (this.child === child) this.child = null;
      });
      child?.on?.("error", () => {
        if (this.child === child) this.child = null;
      });
      return true;
    } catch {
      return false;
    }
  }

  async speak(text, { openaiKey = "", voiceName = "marin", onPcmChunk } = {}) {
    this.stop();
    const clean = cleanSpeechText(text);
    if (!clean) return false;
    if (openaiKey && typeof onPcmChunk === "function") {
      const controller = new AbortController();
      this.abort = controller;
      try {
        const ok = await this.speakOpenAI(clean, {
          openaiKey,
          voiceName,
          onPcmChunk,
          signal: controller.signal,
        });
        if (this.abort === controller) this.abort = null;
        if (ok || controller.signal.aborted) return ok;
      } catch {
        if (this.abort === controller) this.abort = null;
        if (controller.signal.aborted) return false;
      }
    }
    return this.spawnNative(clean);
  }
}

module.exports = {
  teluguToPhonetic,
  cleanSpeechText,
  SystemSpeaker,
  WIN_SAPI_SCRIPT,
};
