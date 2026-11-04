# 🌸 Aura Skincare — Autonomous AI Voice Customer Experience (CX) Agent

<div align="center">

[![Next.js 16](https://img.shields.io/badge/Next.js-16.4.2-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19.3.1-blue?style=for-the-badge&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Turbopack](https://img.shields.io/badge/Turbopack-Enabled-0284C7?style=for-the-badge)](https://turbo.build/pack)
[![Tests](https://img.shields.io/badge/Tests-62%2F62%20Passing-10B981?style=for-the-badge)](./scripts)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

**An enterprise-grade, sub-second latency browser voice assistant for D2C e-commerce with real-time Indian neural speech (`en-IN`), active client-side barge-in, reverse-engineered `Sec-MS-GEC` v2 DRM protocol, and deterministic policy guardrails.**

[**Explore Live Voice Concierge**](https://realtime-voice-cx-agent.vercel.app) • [**System Architecture & Specs**](https://realtime-voice-cx-agent.vercel.app/architecture) • [**Live Order Console**](https://realtime-voice-cx-agent.vercel.app/orders) • [**Brand Knowledge Center**](https://realtime-voice-cx-agent.vercel.app/policies)

</div>

---

## 1. Executive Summary & Approach

Modern e-commerce voice bots frequently frustrate customers due to sluggish latency, robotic accents, and LLM hallucinations that promise unauthorized refunds.

**Aura Skincare CX (Aria)** solves this with a decoupled, sub-second latency voice pipeline pairing browser-native Voice Activity Detection (`en-IN`) with serverless function calling and an authentic Indian neural voice persona (*Aria*). Rather than delegating business rules to probabilistic LLM prompts, all return windows, cancellation eligibility, and order status transitions are deterministically computed in TypeScript code before the voice engine speaks, preventing hallucinations.

The system features client-side barge-in interruption, a multi-stage phonetic regex normalizer, dynamic courier status integration, and a multi-page operations suite that synchronizes live database mutations across the UI in real time.

---

> [!IMPORTANT]
> ### ⚡ Engineering Deep-Dive: Microsoft Upstream TTS Protocol Reverse-Engineering
> - **The Incident:** Microsoft enforced an abrupt upstream breaking security migration across their Edge Speech WebSocket clusters (`speech.platform.bing.com`). Upstream servers deprecated legacy v1 handshakes with `Unexpected server response: 200` (WebSocket protocol downgrade / rejection) and strictly mandated a brand-new **`Sec-MS-GEC` v2 DRM protocol** (`Sec-MS-GEC-Version: 2-143.0.3650.75`), breaking third-party voice libraries worldwide.
> - **The Native TypeScript Solution:** Rather than falling back to robotic browser voices or waiting days for package maintainers to patch their libraries, I dug into raw network traces and reverse-engineered Microsoft's native v2 DRM protocol in pure TypeScript (`lib/secMsGec.ts`). By implementing the 64-bit polynomial checksum (`CS64`), windowed Windows NT epoch ticks (epoch 1601 in 100ns intervals), and round-14 custom SHA-256 constant adjustments (`0xc9dc06a7`), I restored 100% reliable, studio-grade `en-IN-NeerjaNeural` speech synthesis with zero external dependencies across local and Vercel serverless cloud runtimes.

---

## 2. Key Capabilities & Technical Highlights

| Capability | Category | Technical Implementation |
| :--- | :--- | :--- |
| **Real-Time Indian Voice Persona** | Voice AI | Studio-grade neural voice (*Aria*, `en-IN-NeerjaNeural`) with natural pronunciation of Indian names and currency (*Rupees*). |
| **Sub-Second Latency Budget** | Performance | ~775ms round-trip latency budget (VAD 220ms, STT 180ms, LLM/Tool 240ms, AST Normalizer 15ms, TTS 120ms). |
| **Client-Side Barge-In** | Audio Engineering | Instant playback ducking and AudioContext cancellation when customer speech onset is detected. |
| **Deterministic Policy Guardrails** | AI Safety | Cancellations and returns strictly validated in code (`lib/orderDatabase.ts`); model cannot hallucinate unauthorized refunds. |
| **Phonetic Entity Normalizer** | NLP / Regex | Parses spoken variants (*"order 101"*, *"ORD one zero one"*, *"o r d 101"*) into canonical `ORD-101`. |
| **Live Function Calling & OMS Sync** | Full-Stack | Serverless tool execution (`get_order_details`, `cancel_order`) that mutates the live store and updates the UI in real time. |
| **Post-Call CRM Telemetry** | Observability | Generates structured JSON records (intent, order ID, resolution status, executive summary, sentiment analysis). |
| **Interactive Test Scenarios** | Developer UX | 1-click test chips for tracking, valid cancellation, invalid cancellation, expired return, and out-of-scope queries. |
| **Modular Operations Console** | UI Architecture | Dedicated pages for Voice Studio (`/`), Live Orders (`/orders`), Brand Policies (`/policies`), Analytics (`/analytics`), and System Design (`/architecture`). |

---

## 3. End-to-End System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CLIENT BROWSER (Next.js 16 / React 19)                │
├─────────────────────────────────────────────────────────────────────────────┤
│ 1. [Microphone Stream (16kHz)] ──> Web Speech API (en-IN)                   │
│ 2. [Web Audio AnalyserNode]   ──> 60fps Reactive Waveform Canvas Visualizer │
│ 3. [Client-Side VAD Engine]   ──> Active Barge-In / Interruption Ducking     │
└───────────────────────────────────────┬─────────────────────────────────────┘
                                        │ User Utterance Payload
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                    SERVERLESS BACKEND (/api/chat & /api/orders)              │
├─────────────────────────────────────────────────────────────────────────────┤
│ 4. [Regex Entity Extractor]   ──> Normalizes "order 101" -> "ORD-101"       │
│ 5. [LLM Function Caller]      ──> Executes get_order_details / cancel_order  │
│ 6. [Deterministic Policy Engine] -> Enforces 7d returns & processing cancel │
│ 7. [Voice Normalizer]         ──> Converts ₹ -> Rupees; strips markdown     │
└───────────────────────────────────────┬─────────────────────────────────────┘
                                        │ Spoken Text Payload
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                 SYNTHESIS & PRESENTATION LAYER (Aria en-IN)                 │
├─────────────────────────────────────────────────────────────────────────────┤
│ 8. [Indian Neural Voice Engine] -> Speaks in natural Indian female cadence  │
│ 9. [Post-Call Telemetry]        -> Produces structured CRM JSON outcome     │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Multi-Page Operations Console

1. **`/` (Live Voice Studio):** Real-time conversational interface with reactive 60fps canvas waveform, live state badges (Listening / Thinking / Speaking), 1-click interactive demo scenarios, live transcript stream, and post-call audit modal.
2. **`/orders` (Live Order Management System):** Real-time mock database cards for `ORD-101`, `ORD-102`, and `ORD-103`, complete with an interactive Order Creation Studio with catalog chips and dynamic voice synchronization. When Aria cancels `ORD-103` on a call, the status badge here updates from `Processing` to `Cancelled` in real time!
3. **`/policies` (Brand Knowledge Hub):** Comprehensive, searchable policy cards covering Shipping, 7-Day Returns, Cancellations, and COD limits, accompanied by an interactive Policy Simulator.
4. **`/analytics` (CRM Telemetry Console):** Archive of completed calls with inspectable JSON records, 1-click clipboard copy, and resolution metrics.
5. **`/architecture` (System Design Dossier):** Interactive pipeline diagrams, latency waterfall, and deep-dive technical engineering trade-offs.

---

## 5. Architectural Deep-Dive & Engineering Trade-Offs

### 1. Architectural Rationale: Why Decoupled Serverless Voice?
We selected a Decoupled Serverless Modular Voice Architecture built with Next.js 16, TypeScript, Client-Side VAD, and Dual-Tier Speech Synthesis for deliberate production reasons:
1. **Zero Container Cold-Starts & Instant Uptime:** In containerized cloud environments (like Render or Fly.io), persistent WebSockets and agent container workers experience 50–90 second cold-start spin-down delays. By packaging the full-stack app into serverless routes on Vercel, the application boots in < 200ms with 100% guaranteed uptime for all users.
2. **In-Memory Transactional Store vs. External Hosted DB:** We selected an in-memory transactional store (`lib/orderDatabase.ts`) for zero-latency demonstration. This eliminates 150–300ms of external network round-trip latency over the public internet, protecting our sub-second voice turnaround budget and avoiding database credential expiration or connection limits.
3. **Browser-Native Web Audio vs. LiveKit WebRTC Transport:** In previous Voice AI engineering projects, I gained extensive experience building full-duplex WebRTC voice agents using LiveKit (orchestrating LiveKit rooms, SFU audio egress, and participant dispatchers). While LiveKit is the ideal architecture for high-throughput production telephony, it requires a dedicated media server cluster and cloud token generation for every session. For zero-setup web demonstrations, browser-native Web Audio/Speech guarantees instant execution for any visitor directly in their browser without requiring live media tokens, WebRTC port provisioning, or cloud infrastructure overhead.
4. **Deterministic Guardrail Insertion:** In pure black-box speech-to-speech models, it is difficult to intercept speech before the model promises an unapproved refund. Decoupling tool execution allows our deterministic policy middleware to compute canonical states (`can_cancel`, `can_return`, `denial_reason`) in code before the voice engine phrases the output.
5. **Authentic Indian Voice Persona:** Built specifically for Indian D2C commerce, featuring an authentic Indian English voice persona (`en-IN`). We combined browser `en-IN` speech recognition with Indian neural voice synthesis, completely avoiding the American voice limitations present in other live audio models.

### 2. Hardest Engineering Challenges: Entity Normalization & Microsoft TTS Protocol Migration
1. **Phonetic Entity Normalization & Conversational Barge-In:**
   - **The Problem:** Standard Speech-to-Text often transcribes Order IDs phonetically in multiple ways (*"ORD 101"*, *"order 101"*, *"ORD one zero one"*, *"o r d 101"*), causing database lookup failures. Furthermore, long agent answers felt like an un-interruptible monologue that trapped the user.
   - **The Solution:** 
     - Engineered a multi-stage regex entity extractor in `lib/orderDatabase.ts` that handles spoken numerical variations and normalizes them into canonical `ORD-XXX` format before querying the database.
     - Engineered an active client-side **Barge-In listener**: the instant customer speech onset or a manual trigger (Spacebar/Tap) is detected during agent playback, the audio context is cancelled immediately, ducking the sound and switching state back to Listening seamlessly.

2. **Reverse-Engineering Microsoft's Breaking Upstream Protocol Update (`Sec-MS-GEC` v2 DRM Migration):**
   - **The Problem:** Microsoft deprecated legacy v1 handshakes globally; all v1 requests were rejected with `Unexpected server response: 200` (WebSocket protocol downgrade / rejection) and strictly mandated a brand-new **`Sec-MS-GEC` v2 DRM protocol** (`Sec-MS-GEC-Version: 2-143.0.3650.75`), breaking third-party voice libraries worldwide overnight.
   - **The Solution:** Built a native, zero-dependency cryptographic token generator in TypeScript (`lib/secMsGec.ts`):
     - Calculated 5-minute windowed Windows NT ticks (epoch 1601) scaled to 100-nanosecond intervals (`3,000,000,000` ticks).
     - Constructed a SHA-256 hash schedule with Microsoft's custom 57-byte prefix and executed the custom round-14 constant adjustment (`0xc9dc06a7`).
     - Computed a 64-bit checksum using polynomial coefficients (`CS64`) over the client token.
     - Formatted the composite `<16-hex CS64>-<64-hex SHA-256>` token paired with `Sec-MS-GEC-Version: 2-143.0.3650.75`.
     - Streamed 24kHz 48kbps MP3 audio directly through `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` with in-memory RAM caching for instant 0ms replay.

### 3. Strategic Roadmap: High-Impact Next Steps
1. **Transport Transition to LiveKit WebRTC:** Transition the audio transport layer from browser Web Audio to a dedicated LiveKit WebRTC pipeline with server-side Silero VAD and deepgram streaming STT for bi-directional, full-duplex streaming with < 150ms voice turnaround.
2. **Customer Profile & Unified CRM Layer:** Implement a comprehensive customer profile system linking authenticated phone numbers and accounts to historical purchases, skin quiz diagnostics (e.g. Oily vs Combination, acne-prone, retinol sensitivity), and lifetime loyalty status.
3. **Hinglish Code-Switching & Phonetic Dictionaries:** Indian D2C customers frequently blend Hindi and English (*"Mera order ORD-101 kab deliver hoga?"*, *"Mujhe return karna hai"*). Fine-tuning the phoneme dictionary for blended Hinglish drives higher first-turn resolution.
4. **Dynamic Courier Webhook Integrations:** Replace static courier statuses with live BlueDart and Delhivery tracking API webhooks with real-time GPS coordinates and rider dispatch signals.

### 4. High-Scale Production: Scaling to 10,000+ Daily Conversations
1. **Transactional State & ACID Row-Level Locking:** Transition to production PostgreSQL. When a customer initiates a cancellation on call, execute atomic transactions with row-level locking (`SELECT ... FOR UPDATE`) to prevent race conditions with 3PL warehouse fulfillment dispatch systems, eliminating double-refund risks.
2. **Customer Profile Pre-Hydration at SIP/WebRTC Handshake:** Pre-fetch user profiles and order histories during telephony handshake (e.g., Twilio SIP or LiveKit room connect) so the prompt is hydrated before the caller's first word.
3. **Semantic Policy Caching:** Implement semantic vector caching for repetitive policy FAQs (*"What is the return window?"*, *"What is COD limit?"*), dropping time-to-first-token to < 80ms and cutting token inference costs by > 45%.
4. **Telemetry, Tracing & Cost Monitoring:** Integrate production observability tools (such as Helicone or Langfuse) to track latency percentiles (p50/p95/p99), token burn rate, policy compliance score, and automated prompt injection protection.
5. **Human Warm-Handoff Protocol:** Implement an automated escalation webhook routing to human support representatives with live call transcripts and customer context when sentiment analysis detects caller frustration across consecutive turns.

---

## 6. Testing & Deterministic Verification

The codebase includes an automated unit and integration test suite covering 62 distinct test cases:

```bash
# Run Policy Engine, Regex Normalizer & Voice AST Unit Tests (44 Tests)
npx tsx scripts/test-engine.mjs

# Run Serverless API Route Integration Tests (18 Tests)
npx tsx scripts/test-api.mjs
```

### Verified Test Matrix:
- **PASS**: Canonical & spoken regex normalization (`"ord 101"`, `"ORD one zero three"`, `"o r d 101"` $\to$ `ORD-101`).
- **PASS**: `ORD-101` tracking lookup (BlueDart, Out for Delivery by 6 PM).
- **PASS**: `ORD-101` cancellation rejection with doorstep refusal advice.
- **PASS**: `ORD-102` delivered status lookup (Delhivery, delivered 14 days ago).
- **PASS**: `ORD-102` return rejection due to 7-day unopened policy expiration.
- **PASS**: `ORD-103` cancellation approval and in-memory status mutation from `Processing` $\to$ `Cancelled`.
- **PASS**: Graceful error recovery for `ORD-999` (non-existent order).
- **PASS**: Out-of-scope inquiry boundary enforcement (*"Book a flight to Goa"*).
- **PASS**: Voice AST normalization (stripping markdown, ₹ $\to$ Rupees).
- **PASS**: Structured JSON call summary generation matching CRM schema.

---

## 7. Getting Started & Local Development

### Prerequisites
- Node.js 18+ (tested on Node v24)
- npm or pnpm

### Installation & Run

```bash
# Clone the repository
git clone https://github.com/aaritmehta15/realtime-voice-cx-agent.git
cd realtime-voice-cx-agent

# Install dependencies
npm install

# (Optional) Copy environment template for live cloud LLM keys
cp .env.example .env.local

# Run automated verification test suite
npm test

# Run development server with Turbopack
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

> **Zero-Config Demonstration:** The application includes an intelligent deterministic conversational engine that works **immediately out-of-the-box with zero API keys required**. All order lookups, policy questions, and cancellations function instantly. Adding a `GROQ_API_KEY` or `GEMINI_API_KEY` in `.env.local` unlocks live cloud neural LLM inference.

---

## 8. Deployment on Vercel

The application is optimized for zero-config Vercel deployment:
1. Push your repository to GitHub.
2. Import the project into [Vercel](https://vercel.com).
3. Framework Preset: **Next.js** (detected automatically).
4. Deploy! Vercel automatically configures HTTPS (required for browser microphone access) and edge caching.

---

## 9. Tech Stack Summary

| Layer | Technologies |
| :--- | :--- |
| **Frontend Framework** | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| **Audio Processing** | Web Audio API, Web Speech API (`en-IN`), AudioContext Unlocking, 60fps Canvas Visualizer |
| **Speech Synthesis** | Reverse-Engineered `Sec-MS-GEC` v2 DRM WebSocket Protocol, `en-IN-NeerjaNeural` |
| **AI & Inference** | Groq (LLaMA 3.3 70B Versatile), Google Gemini 2.0 / 1.5 Flash, Zero-Key Deterministic Fallback Engine |
| **State & Data Store** | Transactional singleton memory store attached to `globalThis`, Real-Time OMS Sync |
| **Icons & Design** | Lucide React, Botanical Luxury Design System with Dark Mode glassmorphic tokens |
| **Testing** | Automated unit & integration suite via `scripts/test-engine.mjs` and `scripts/test-api.mjs` |

---

## 10. Author & License

- **Author:** [Aarit Mehta](https://github.com/aaritmehta15)  
- **License:** [MIT License](LICENSE)
