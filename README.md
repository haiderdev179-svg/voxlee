# Voxlee 🎙️

Voxlee is a voice tutor for practicing a language by talking. You pick a language, level and topic, speak into your microphone, and it answers out loud and corrects your mistakes as you go. It uses the Gemini Live API.

## ✨ What it does

- Holds a spoken conversation, and stops talking when you interrupt
- Shows a live transcript of both sides
- Offers 9 languages (English, Spanish, French, German, Japanese, Korean, Chinese, Hindi and Portuguese), some with regional variants
- Has 3 skill levels, 7 conversation topics and 5 voices
- Lets you mute your microphone
- Tries to reconnect if the session drops
- Includes light and dark themes

## 🧠 How it works

```
Browser ── GET /api/token ──► Next.js server (holds GEMINI_API_KEY)
   │      ◄── short-lived token
   │
   └── WebSocket ──► Gemini Live API
          microphone: 16 kHz PCM via an AudioWorklet
          replies:    24 kHz audio plus transcripts
```

Your API key stays on the server. The browser gets a token that expires after 30 minutes and allows two uses, then streams audio directly to Gemini, so audio doesn't pass through the app's server.

## ⚙️ Tech stack

Next.js 16, React 19, TypeScript, `@google/genai`, Zustand, Web Audio API, Tailwind CSS and Three.js for the orb.

## 🚀 Run it locally

You need Node.js 20.9 or later, pnpm and a Gemini API key.

```bash
git clone https://github.com/haiderdev179-svg/voxlee.git
cd voxlee
pnpm install
```

Create a `.env.local` file:

```bash
GEMINI_API_KEY=your_key
```

Then start the app:

```bash
pnpm dev
```

Open http://localhost:3000, allow microphone access and click **Connect**.

The model is set in `lib/constants.ts`. If the session won't connect, check that the model there is still available in Google's [model list](https://ai.google.dev/gemini-api/docs/deprecations).

## 📁 Where things are

```
app/api/token/route.ts                issues the short-lived token
components/ui/services/liveManager.ts live session, audio and tutor prompt
components/store/useAudioStore.ts     app state
public/worklets/mic-processor.js      microphone capture
lib/constants.ts                      model, languages, topics, voices
```

## 🚧 Known limitations

- The microphone picker doesn't yet change which device is recorded.
- The orb animation doesn't react to the real audio level.
- Transcripts aren't saved after you leave the page.
- There's no sign-in or rate limit. Add both before putting it on a public URL.
