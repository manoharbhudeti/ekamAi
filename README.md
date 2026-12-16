# ekamAi — Mobile-First Voice & Interview AI Copilot (PWA)

A lightweight, real-time, mobile-first AI chatbot built with **React + Vite**, a single **Vercel Serverless Function** (`api/chat.js`), the **Web Speech API** for zero-cost voice input, and the **Google Gemini API** (`gemini-3.5-flash-lite` with automatic fallback to `gemini-3-flash-preview` and `gemini-3.8-flash`) for sub-2-second streaming text replies.

## Features

- **Voice Input -> Text Replies**: Touch-friendly microphone button (`44x44px+`) using the browser's native `SpeechRecognition` / `webkitSpeechRecognition` API with live interim transcripts, pulsing listening indicator, and graceful text-only fallback when unsupported or denied.
- **Real-Time SSE Streaming**: Streams Gemini responses chunk-by-chunk from `api/chat.js` using Server-Sent Events (`ReadableStream`) with zero API keys exposed to the browser.
- **Mobile-First PWA UI**: `100dvh` full-viewport layout, `env(safe-area-inset-bottom)` support, auto-growing textarea (`Enter` to send, `Shift+Enter` for newline), Markdown formatting (bold, lists, code blocks with copy), light/dark mode toggle, and Clear Chat.
- **Session Context & 429 Handling**: Sends recent conversation history for context and handles `429` rate-limit responses with a friendly retry prompt.

## Run Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure your free Gemini API key**:
   Create a `.env` file (or `.env.local`) from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Get a free key from [Google AI Studio](https://aistudio.google.com/apikey) and set:
   ```env
   GEMINI_API_KEY=your_actual_gemini_api_key
   ```

3. **Start the dev server**:
   - Using Vite (automatically serves `/api/chat` via `vite.config.js` middleware):
     ```bash
     npm run dev
     ```
   - Or using the Vercel CLI:
     ```bash
     npx vercel dev
     ```

## Deploy to Vercel (Free Hobby Plan)

1. Push this project to a GitHub, GitLab, or Bitbucket repository (or use `npx vercel`).
2. Import the repository in [Vercel](https://vercel.com/new).
3. Keep the default framework preset (**Vite**).
4. Add an Environment Variable in Vercel Project Settings:
   - **Name**: `GEMINI_API_KEY`
   - **Value**: your Google AI Studio API key
5. Click **Deploy**.
   - Alternatively, deploy directly from the terminal:
     ```bash
     npx vercel --prod
     ```
     (Make sure `GEMINI_API_KEY` is added in your Vercel project environment variables.)

## Install on Phone (PWA)

- **Android (Chrome)**: Open your deployed Vercel URL, tap the browser menu (`⋮`) -> **Install app** / **Add to Home screen**.
- **iOS (Safari)**: Open your deployed URL, tap **Share** -> **Add to Home Screen**.
