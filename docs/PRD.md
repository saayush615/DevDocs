# DevDocs Copilot — PRD

**Source of truth:** Architecture, scope, and phase boundaries. V0–V3 are shipped (LangGraph, rate limits, PDF, voice input, multi-hop, MCP). **V4 is the final phase:** defect fixes and lifecycle polish. No new product surface.

**Rule:** Frontend never calls AI service directly. Node is the single auth/policy boundary. All retrieval filtered by `user_id` at Qdrant level.

---

## 1. Overview

- **Name:** DevDocs Copilot
- **Stack:** Next.js (TS, App Router, react-hook-form+zod) • Express 5 (Node, better-auth) • FastAPI (LangGraph, Python) • Qdrant • PostgreSQL (Prisma) • Gemini embeddings • Groq LLM • LangSmith • Guardrails AI
- **Target:** Engineers/new hires needing fast, cited answers from internal docs
- **MVP:** Auth, `.md`/`.txt` upload, streamed cited chat, grounding check, persisted conversations

---

## 2. Architecture

```
Next.js (frontend) → Node.js (BFF: auth, quotas, system of record, SSE bridge)
                        ↓  (service-to-service Bearer token)
                     FastAPI (stateless: /ingest, /query + LangGraph)
                        ↓
                     Qdrant (doc_chunks, filtered by user_id)
```

- **Node:** Auth (better-auth), quotas + burst rate limits (V0), usage metering, upload/chat, MCP (V3). Never exposes FastAPI URL to frontend.
- **FastAPI:** Stateless, trusts only service token. `/ingest` chunks+embeds (Gemini) → Qdrant; `/query` runs LangGraph → SSE back to Node.
- **Qdrant:** All queries filtered by `user_id`. Keyword index on `user_id`.
- **Frontend:** Next.js App Router, react-hook-form + zod, streams via SSE; citations in trailing `done` event.

---

## 3. LangGraph

**V1 Target:**
```
START → input_guard
input_guard → fallback_response [invalid]
input_guard → classify_q [valid]
classify_q  → fallback_response [off_topic]
classify_q  → simple_rag [simple OR multi_hop]
simple_rag  → grounding_check
grounding_check → final_answer [grounded]
grounding_check → simple_rag [!grounded AND retry_count<1]
grounding_check → fallback_response [!grounded AND retry_count>=1]
fallback_response → final_answer
final_answer → END
```

**Final (V3, Multi-hop):**
```
START → input_guard
input_guard → fallback_response [invalid]
input_guard → classify_q [valid]
classify_q  → fallback_response [off_topic]
classify_q  → simple_rag [simple]
classify_q  → multi_hop_planner [multi_hop]
simple_rag → grounding_check
multi_hop_planner → retrieve_each (fan-out ≤4) → synthesize → grounding_check
grounding_check → final_answer [grounded]
grounding_check → simple_rag [!grounded AND retry_count<1 AND simple]
grounding_check → multi_hop_planner [!grounded AND retry_count<1 AND multi_hop]
grounding_check → fallback_response [!grounded AND retry_count>=1]
fallback_response → final_answer
final_answer → END
```

- `route_taken`: `simple|multi_hop|blocked|off_topic`. `blocked` only on `input_guard` rejection (zero tokens).
- `retry_count` in state; single retry on grounding fail before fallback.
- Grounding fail-closed. `output_guard` (ProfanityFree+BanList) can replace whole answer with fallback.

### 2.3 Goals (V1 — LangGraph Hardening + Streaming)
- **LangGraph hardening:** Add `retry_count`, handle `off_topic`/`invalid_input`, implement `input_guard` + `fallback_response`, retry-on-grounding (once), wire correct edges.
- **Streaming:** Harden SSE (FastAPI→Node→client), ensure citations arrive in trailing `done` event with no buffering.
- **Polish:** Align contracts with `route_taken` (`simple|multi_hop|blocked|off_topic`), surface clearer errors.
- **Scope:** Remove per-answer feedback loop; multi-hop branch deferred to V3.

### 2.4 Goals (V2 — PDF + Provenance + Voice)
- **PDF ingestion:** Page-aware extraction with page numbers; `source_type: "pdf"`, provenance fields (`page`, `title`, `source_type`, `source_url`); citations include `page`.
- **Voice agent:** Mic input and speech-to-text (browser-first). The transcript stays in the chat box until the user sends it. Auth-protected `POST /api/voice/transcribe` only if not using browser APIs. Text-to-speech is out of V2.
- **Integration:** Speak → transcribe into the input → user sends → stream. The assistant answer stays text in the chat.

### 2.5 Goals (V3 — Multi-Hop + Connect)
- **Multi-hop:** `multi_hop_planner → retrieve_each (≤4) → synthesize` with dedup; reuse grounding/fallback.
- **Connect:** MCP server on Node (`search_docs`, `get_document`, `query`, `create_flag`) with user context; external agents query with correct isolation.

### 2.6 Non-Goals
- No general-purpose chatbot (no small talk, no unrelated Q&A).
- No real-time collaborative editing of docs.
- No non-text file types (images, video).
- No WhatsApp until paid phase (Meta Business API).
- No text-to-speech (TTS) in V2. Spoken playback of answers is deferred.
- No semantic memory layer (mem0-style). If needed, prefer conversation summarization over unattributed memory.

---

## 3. Architecture

Three-tier system. **Strict, non-negotiable rule: the frontend never calls the AI service directly — all requests go through the Node backend**, which is the single auth boundary, the policy/quota boundary, and the system of record.

```
Next.js (frontend)
   │ HTTPS (better-auth session cookie)
   ▼
Node.js (BFF / backend)
   │ - Auth & sessions (better-auth)
   │ - Postgres: users, documents, conversations, messages, usage/quota
   │ - Quotas + rate limiting (V0)
   │ - Document extraction (V1): md/txt, PDF, GitHub, web URL
   │ - MCP server: search_docs, get_document, query, create_flag (V3)
   │ - Calls FastAPI with a service-to-service token
   ▼
FastAPI (AI service, stateless)
   │ - /ingest: provenance-aware chunk + embed + upsert to Qdrant
   │ - /query: LangGraph agent execution (routing, retrieval, grounding check)
   ▼
Qdrant (vector DB)
```

### 3.1 Frontend (Next.js)
- Auth pages (signup/login) using the better-auth client (`frontend/lib/auth-client.ts`).
- All client-side forms (signup/login and any future forms) use **react-hook-form** for state/submission handling and **zod** schemas for validation (`zodResolver`), zod schemas co-located in `frontend/lib/`.
- Document upload page + document list/status view.
- Chat interface with streaming responses and inline citations. Citations render on the stream-complete SSE event (they arrive in the trailing event, not with tokens).
- Conversation history sidebar.
- V0: friendly "daily limit reached" (`429`) states on chat and documents pages.

### 3.2 Backend (Node.js)
- Framework: Express 5. ESM (`module: nodenext`); relative imports use explicit `.js` extensions.
- Responsibilities:
  - **Auth** via **better-auth** (email + password): signup, login, session validation, session cookies. Mounted as a single handler at `/api/auth/*` (§6).
  - **Quotas + rate limiting (V0):** enforces per-user daily quotas and per-IP burst limits *before* starting upload or chat work; returns `429` pre-SSE.
  - **Usage metering (V0):** persists per-user daily counts (`UsageDaily`) from Node's own request tracking — FastAPI reports no token usage in V0.
  - **Document upload endpoint:** accepts file/URL/repo link, extracts raw text (V1: md/txt/PDF/GitHub/web via `extract.service.ts`), stores metadata, forwards content + provenance to FastAPI `/ingest`.
  - **Chat endpoint:** accepts question + conversation_id, checks quota, forwards to FastAPI `/query/stream` with service-to-service auth, streams the response back via SSE (token-by-token), persists message + citations + route.
  - **MCP server (V3):** `search_docs`, `get_document`, `query`, `create_flag` tools; all AI work still routed through FastAPI.
  - Conversation CRUD endpoints.
  - **Never exposes FastAPI's URL or embedding/LLM logic to the frontend.**

### 3.3 AI Service (FastAPI)
- Stateless. Trusts only requests carrying a valid service-to-service token (`auth.py`) issued by Node.
- Responsibilities:
  - `/ingest`: chunk incoming text (heading-aware; page-boundary-safe for PDFs), embed, upsert to Qdrant with payload `{document_id, user_id, chunk_index, content_preview, title, source_type, source_url, page?, heading?}`.
- `/query`: run the LangGraph agent (§4) and stream the final answer + citations back to Node. (V0: no token-usage reporting — per-node `usage_metadata` is a V1+ addition.)
  - **Observability (V0):** every graph run emits a **LangSmith** trace (per-node spans, route, grounding verdict, token usage). Enabled by env (`LANGSMITH_TRACING`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT`).
  - **Safety guardrails (V0):** `input_guard` screens the question (regex prompt-injection filter + **Guardrails AI** `ProfanityFree`) before classification; `grounding_check` keeps the existing simple custom validator; `output_guard` screens the final answer (**Guardrails AI** `ProfanityFree` + `BanList`, terms from `GUARD_BANNED_WORDS`). Input/output guard nodes are env-toggleable and fail closed.
- Embedding model: Gemini `gemini-embedding-001/002` (free tier); dimension in `settings.EMBEDDING_DIM` (`app/config.py`). **Embeddings stay on Gemini.**
- LLM: **Groq** (`langchain-groq`, `GROQ_API_KEY`); env-configurable model (`LLM_MODEL`, `LLM_TEMPERATURE`); used for classification, answer drafting, and grounding.
- Node is the only client. FastAPI enforces no policy — V0 quotas are enforced entirely by Node.

### 3.4 Vector Database (Qdrant)
- Collection: `doc_chunks`.
- Vector size matches the embedding model output (768 for the configured Gemini truncation).
- Payload fields: `document_id`, `user_id`, `chunk_index`, `content_preview`, `title`, `source_type`, `source_url`, `page`, `heading`. A keyword index exists on `user_id` so filtered searches do not full-scan.
- **All queries are filtered at the Qdrant query level** by `user_id`. No cross-user leakage, ever.

### 3.5 Code Quality & Language Standards
- **Language:** TypeScript for the Next.js frontend and Node.js backend (strict mode in `tsconfig.json`). FastAPI is Python with type hints; Pydantic models for all request/response schemas.
- **Linting:** ESLint configured for both TS packages, extending recommended TypeScript rules.
- **Frontend forms:** react-hook-form + zod (`@hookform/resolvers`) for all client-side forms; no hand-rolled `useState`-per-field form handling.
- **Formatting:** Prettier per package. Backend: single quotes. Frontend: double quotes + `prettier-plugin-tailwindcss`. Run `format` inside each package; never apply one style repo-wide.
- **Package manager:** pnpm for frontend and backend; `uv` for ai-service Python deps.
- **Enforcement:** lint + format + typecheck must pass for a phase's definition of done. Backend typecheck = `pnpm build` (runs `tsc`).

---

## 4. Data Model (Key)

**Implemented (MVP):**
- `User` (better-auth), `Document` (userId,title,sourceType,status,chunkCount,createdAt; status: pending|chunking|embedded|failed)
- `Conversation` (userId,title,createdAt)
- `Message` (conversationId,role,content,citations Json?,routeTaken,createdAt)

**Planned:**
- **V0:** `UsageDaily` (userId,date,queryCount,uploadCount; unique[userId,date]) — Node-enforced
- **V1:** `Document` += `sourceUrl,contentHash,fetchedAt,chunkConfig,embeddingModel`

---

## 5. Data Model (Postgres)

Auth tables (`User`, `Session`, `Account`, `Verification`) are created and managed by better-auth via the Prisma adapter — do not define them manually. Domain tables reference user ids.

### 5.1 Implemented (MVP)
```prisma
model User { id, name, email, emailVerified, image, createdAt, updatedAt } // better-auth-managed
model Document { id, userId, title, sourceType, status, chunkCount, createdAt }
// status: pending | chunking | embedded | failed
model Conversation { id, userId, title, createdAt }
model Message { id, conversationId, role, content, citations(Json), routeTaken, createdAt }
```

### 5.2 Planned (per phase)
V0 — usage metering (simplified: request counts only; token columns deferred to V1+):
```prisma
model UsageDaily {
  id          String   @id @default(cuid())
  userId      String
  date        DateTime @db.Date
  queryCount  Int      @default(0)
  uploadCount Int      @default(0)
  @@unique([userId, date])
}
```
Lifetime caps need no extra columns — Node enforces them with a `COUNT(*)` at create time.

V1 — provenance + feedback:
- `Document` += `sourceUrl`, `contentHash` (dedup), `fetchedAt`, `chunkConfig`, `embeddingModel`.
- `Message.feedback` enum (`none | up | down`) + `POST /api/chat/:messageId/feedback`.

---

## 6. API Contracts

**Node → FastAPI** (service-to-service; every request needs `Authorization: Bearer <SERVICE_TOKEN>`)

```
POST /ingest
Request:  { document_id, user_id, content, source_type, source_url?, title?, sections? }
Response: { status: "embedded", chunks_created: <int> }     // usage.embedding_tokens added in V1+

POST /query/stream   (SSE; used by web chat)
Request:  { conversation_id, user_id, question, history: [{role, content}], top_k }
Stream events:
  data: {"token": "word "}          (repeated until the answer completes)
  data: {"done": true, citations: [...], route_taken: "..."}   // usage added in V1+

POST /query   (JSON; used by the MCP query tool and ad-hoc testing)
Request:  same body as /query/stream
Response: { answer, citations, route_taken }                  // usage added in V1+
```

`route_taken` is `simple` | `multi_hop` | `blocked`. A `blocked` run (input_guard rejection) returns a canned refusal with empty citations and no usage.

**Next.js → Node** (better-auth under the hood; session cookie)

```
POST /api/auth/sign-up/email      POST /api/auth/sign-in/email      POST /api/auth/sign-out
GET  /api/auth/get-session
POST /api/documents/upload        (multipart file; or URL/repo link in V1)
GET  /api/documents               (list with status)
POST /api/chat                    (question, conversation_id) → SSE streamed response
GET  /api/conversations/:id
POST /api/chat/:messageId/feedback    (V1)
```

FastAPI must never be called from the frontend directly. All FastAPI endpoints require the service-to-service token.

---

## 6. Non-Functional

- **Isolation:** `user_id` at Qdrant (mandatory).
- **Quotas + rate limits (V0):** Daily quotas, lifetime caps, per-file size cap, per-user/IP burst (chat/upload/auth). Enforced by Node before work → `429` (never cut stream).
- **Guardrails (V0):** `input_guard` (regex + Guardrails AI ProfanityFree) before classify; `grounding_check` fail-closed; `output_guard` (ProfanityFree+BanList) after final. Env-toggleable.
- **Observability:** LangSmith on every run (spans, route, grounding, token usage).
- **Streaming:** SSE FastAPI→Node→client; citations in trailing `done` event.
- **Security:** Size caps, never expose secrets, never call FastAPI from the frontend. SSRF protection applies only if URL ingestion is ever added (it is out of scope).
- **Config:** Env-driven (`.env` only; never hardcoded). Never read/commit `.env` (use `.env.example`).
- **Code:** TS strict (Node/Next), Python type hints (FastAPI). ESLint+Prettier per package. `pnpm` (frontend/backend), `uv` (ai-service). No comments unless asked.

---

## 7. V4 — Final polish

V0 through V3 delivered the product: auth, quotas, burst limits, guardrails, PDF provenance, voice input, multi-hop RAG, and the MCP server. V4 is the close-out. Ship the items below, then stop.

### 7.1 Defects

- **`top_k` is dropped.** Node’s AI client JSON-encodes `tok_k`. FastAPI’s `QueryRequest` only accepts `top_k` (default 5). Every web and MCP query therefore retrieves at the default depth. V4 renames the field to `top_k`.
- **Documents have no end of life.** `DELETE /api/conversation/:id` exists. Documents have upload, list, and get only. Lifetime document caps (`COUNT(*)` at create) then trap the user: a failed or obsolete file cannot be removed, and its Qdrant points are never deleted. V4 adds `DELETE /api/document/:id`, scoped by `user_id`, which deletes the Postgres row and the matching Qdrant points (`document_id` + `user_id`). A `failed` document can be retried without creating a second row.
- **The SSE stream is a replay.** `POST /query/stream` calls `graph.ainvoke()`, then splits the finished answer on spaces. The client cannot show tokens until the graph has fully finished, and a dropped connection still paid for the whole run before the first byte. V4 streams from the answer-producing node via `graph.astream()`. Citations and `route_taken` stay on the trailing `done` event. Node keeps proxying SSE and still persists the assistant message only after `done`.

### 7.2 Operability

- **Health.** `GET /api` and `GET /` return welcome text. V4 replaces them with probes: Node `GET /api/health` checks Postgres; FastAPI `GET /health` checks that the `doc_chunks` collection is reachable. Neither probe calls the LLM.
- **Second-machine setup.** The README must include `pnpm prisma migrate dev`, `pnpm prisma generate`, copying `ai-service/app/.env.example` → `ai-service/app/.env`, installing the Python env, and the rule that backend `AI_SERVICE_TOKEN` equals ai-service `SERVICE_TOKEN`.
- **Proof, not an eval harness.** One CI workflow runs lint + format check + typecheck (`pnpm build` in backend and frontend). A small smoke set covers: retrieval filtered by `user_id` (no cross-user hits), ingest `status !== "embedded"` flips the document to `failed`, and quota or burst rejection returns `429` before any SSE bytes. No golden-set scoring, no BM25, no cross-encoder.

### 7.3 Spec

This document is the source of truth and it has drifted: two sections titled “Architecture”, two sections numbered 6, and a “Planned” `UsageDaily` that already shipped. V4 rewrites those sections so each behavior is described once, as it exists in code, and moves anything not built into Non-Goals.

### 7.4 Acceptance

- Web and MCP queries send `top_k`, and retrieval uses that value.
- Deleting a document removes the row, frees the lifetime slot, and deletes that user’s chunks for that document only.
- Chat shows tokens during generation. Citations arrive once, on `done`.
- A clean machine can follow the README to sign up, upload a PDF, and receive a page-cited answer.
- CI is green on lint and typecheck, and the three smoke checks above are automated.

### 7.5 Out of V4

WhatsApp, text-to-speech, semantic memory, email verification, per-token budgets, GitHub or URL ingestion, organization tenancy, RBAC, departments, Slack, Discord, and an admin UI. Those stay non-goals. Product ends at V4.

---
**Rules:** Never read/commit `.env` (use `.env.example` only). ESM requires `.js` extensions. Prisma client in `backend/src/generated/prisma` (gitignored) — run `prisma generate`. AI `/ingest` can return 200 on failure — check `status !== 'embedded'`. Avoid adding comments.

---
*Last updated: 2026-12-07.*