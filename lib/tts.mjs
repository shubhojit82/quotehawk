// One voice for Maya everywhere. With TTS_API_KEY set, the website and the phone agent both play audio made by the same
// OpenAI-compatible text-to-speech service (TTS_API_URL, TTS_MODEL, TTS_VOICE), so she sounds the same to every customer.
// Without it the phone uses an Amazon Polly voice through Twilio and the website uses the best voice in the visitor's browser.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const ttsOn = (env) => Boolean(env.TTS_API_KEY);
const secret = (env) => env.SESSION_SECRET || env.ADMIN_PASSWORD || env.INBOUND_SECRET || '';
export const ttsSign = (text, env) => createHmac('sha256', secret(env)).update(`tts|${text}`).digest('hex').slice(0, 32);
export const ttsSigOk = (text, sig, env) => {
  const a = Buffer.from(ttsSign(text, env)), b = Buffer.from(String(sig));
  return a.length === b.length && timingSafeEqual(a, b);
};
// A link the phone can play. Signed, so only words the server itself chose can be turned into speech.
export const ttsUrl = (origin, text, env) => `${origin}/api/tts?text=${encodeURIComponent(text)}&sig=${ttsSign(text, env)}`;

const STYLE = 'Speak as Maya, a warm, welcoming, sweet-sounding young woman on the phone: friendly, calm and natural, with a gentle smile in the voice.';
export async function synthesize(text, env, f = fetch) {
  const model = env.TTS_MODEL || 'gpt-4o-mini-tts';
  const res = await f(env.TTS_API_URL || 'https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.TTS_API_KEY}` },
    body: JSON.stringify({ model, voice: env.TTS_VOICE || 'coral', input: text, response_format: 'mp3', ...(/gpt-4o/.test(model) && { instructions: env.TTS_STYLE || STYLE }) }),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new Error(`The voice service answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
