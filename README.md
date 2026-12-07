# DevDocs Copilot

An internal knowledge-assistant web app. Engineers upload docs (`.md`, `.txt`, and more in V1) and ask questions in plain English. The system retrieves relevant chunks, answers with citations, and grounds every response in source material — no guessing.

**Target user:** Engineers and new hires who need fast, cited answers from internal documentation.

**Detailed spec:** [`docs/PRD.md`](docs/PRD.md) is the source of truth for architecture, scope, and phase boundaries.

---

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js (TypeScript, App Router, react-hook-form + zod) |
| Backend | Node.js + Express 5 (TypeScript, better-auth) |
| AI Service | FastAPI (Python) + LangGraph |
| Vector DB | Qdrant |
| Database | PostgreSQL (Prisma ORM) |
| Embeddings | Gemini Embedding API |
| LLM | Groq (`langchain-groq`, `LLM_MODEL` env var) |
| Observability | LangSmith |
| Guardrails | Guardrails AI (`ProfanityFree`, `BanList`) + regex prompt-injection filter |

---

## Architecture

```
Next.js (frontend)
   │ HTTPS (session cookie)
   ▼
Node.js (BFF / backend)
   │  Auth, quotas, system of record
   │  Calls FastAPI with a service-to-service token
   ▼
FastAPI (AI service, stateless)
   │  /ingest — chunk + embed + upsert to Qdrant
   │  /query  — LangGraph agent (route, retrieve, ground, answer)
   ▼
Qdrant (vector DB)
```

**Non-negotiable rule:** the frontend never calls the AI service directly. All requests go through Node.

---

## MVP (Delivered)

- [x] User auth (signup/login) via better-auth
- [x] Upload `.md` / `.txt` with status transitions (`pending → chunking → embedded | failed`)
- [x] Chunk + embed into Qdrant, scoped by `user_id`
- [x] Chat with streamed, cited answers (SSE)
- [x] Conversation history persisted per user
- [x] Query routing (`simple` vs `multi_hop`) + grounding check — falls back to "I don't have enough information" when unsupported

---

## Roadmap

### V0 — Guardrails 
- [x] Groq chat LLM (`langchain-groq`); Gemini retained for embeddings
- [x] LangSmith tracing (per-node spans, route, grounding verdict, token usage)
- [x] Safety guardrails — regex prompt-injection filter + Guardrails AI `input_guard`/`output_guard` (`ProfanityFree`, `BanList`)
- [x] Per-user daily quotas (queries, uploads — simple request counts) + lifetime caps (documents, conversations) + per-file size cap
- [x] **Burst rate limiting per user/IP** on chat, upload, and auth (return `429` before any work)
- [x] `UsageDaily` metering — Node records per-user daily counts and enforces budgets
- [x] `429` surfaced in the UI before any work begins
- [x] Improve Frontend & Fix minor bugs


### V1 — LangGraph Hardening + Streaming
**Goal:** Evolve agent to robust graph with fallback, retry, off-topic handling, and improve streaming.

**LangGraph Design:**
```
START → input_guard
input_guard → fallback_response   [invalid input]
input_guard → classify_q          [valid input]
classify_q  → fallback_response   [route == off_topic]
classify_q  → simple_rag          [route == simple OR route == multi_hop]
simple_rag  → grounding_check
grounding_check → final_answer        [grounded == true]
grounding_check → simple_rag          [grounded == false AND retry_count < 1]
grounding_check → fallback_response   [grounded == false AND retry_count >= 1]
fallback_response → final_answer
final_answer → END
```

- [x] **State:** Add `retry_count` (int, default 0). Track `route` values (`simple`, `multi_hop`, `off_topic`, `invalid_input`). Define `route_taken` as `simple | multi_hop | blocked | off_topic`.
- [x] **Nodes/Edges:** Implement `input_guard` (separates invalid vs allowed), `fallback_response`, wire conditional edges with retry logic.

### V2 — PDF Ingestion + Provenance + Voice Agent (Demo Ready)
**Goal:** Ship PDF ingestion with provenance-rich citations and voice input (STT only)

**PDF Ingestion:**
- [x] **Node Extractor:** PDF parsing (page-aware) with page numbers and text extraction
- [x] **Pipeline:** `source_type: "pdf"`, provenance fields (`page`, `title`, `source_type`, `source_url`), chunker page-aware
- [x] **Citations:** Return `page` in citations; UI supports PDF display context
- [x] **Upload:** Extend document upload to accept PDFs with same status transitions

**Voice Agent (STT only):**
- [x] **Frontend:** Mic input in chat (Web Speech API + fallback to MediaRecorder)
- [x] **STT:** Speech-to-text (browser-first for demo; optional backend `/api/voice/transcribe`)
- [x] **Backend:** Minimal auth-protected transcribe endpoint if not using browser APIs
- [x] **Integration:** Speak → transcribe into the chat box → send when the user clicks send (answer stays text)

**Deferred:** Text-to-speech (TTS) for spoken answers — browser `speechSynthesis` or backend `/api/voice/synthesize`. Not part of V2.

**Deferred if tight:** GitHub repo/URL ingestion (can move to V2b).

**V2 Acceptance:**
- [ ] Upload PDF → `embedded` with page-aware chunks
- [ ] PDF query returns citations that include `page` numbers
- [ ] Voice input works in chat UI (speak question → transcript stays in the box until send)
- [ ] End-to-end works through Node (no direct AI service calls)

### V3 — Multi-Hop + Connect
- [x] **Multi-hop RAG:** `multi_hop_planner → retrieve_each (fan-out ≤4) → synthesize` with dedup; reuse grounding/fallback
- [x] MCP server on Node (`search_docs`, `get_document`, `query`, `create_flag`)
- [x] External agents can query a user's knowledge with correct isolation

### V4 — Final polish
**Goal:** Finish the product that already shipped. V4 closes defects and lifecycle holes. It does not add a new product surface.

The V0–V3 feature set is in place: auth, quotas, burst limits, PDF + provenance, voice input, multi-hop, and MCP. What is left is the difference between a demo that works on the happy path and one you can hand to someone else.

**Fix first**
- [ ] **Retrieval depth:** Node sends `tok_k` on the query body (`backend/src/services/aiClient.service.ts`). FastAPI only reads `top_k`, so the field is ignored and every query uses the default of 5. Rename the key.
- [ ] **Document lifecycle:** Conversations can be deleted. Documents cannot. A failed or unwanted file still counts toward the lifetime document cap, and its chunks stay in Qdrant. Add delete (Postgres row + Qdrant points for that `document_id` and `user_id`) and a retry for `failed` uploads.
- [ ] **Streaming honesty:** `/query/stream` runs the graph with `ainvoke()`, then replays the finished answer word by word. Stream tokens from the answer node with `astream`, and keep citations on the trailing `done` event.

**Make it runnable and checkable**
- [ ] **Health:** Replace the welcome strings with `GET /api/health` (Node: Postgres) and `GET /health` (FastAPI: Qdrant). Docker already health-checks Postgres; the app processes do not.
- [ ] **Setup in this README:** `pnpm prisma migrate dev`, copy `ai-service/app/.env.example` to `ai-service/app/.env`, install Python deps, and note that `AI_SERVICE_TOKEN` and `SERVICE_TOKEN` must match.
- [ ] **Smoke tests + one CI workflow:** user A cannot retrieve user B’s chunks; ingest that returns a non-`embedded` status marks the document `failed`; a quota or burst `429` is returned before SSE starts; lint + typecheck for all three packages. An eval harness stays out of scope.
- [ ] **Spec cleanup:** `docs/PRD.md` still has two “Architecture” sections and two “6.” sections, and it still lists `UsageDaily` and PDF as planned. Reconcile the spec with the code and check the V2 acceptance boxes above only after a real PDF + voice pass.

**V4 acceptance**
- [ ] A query from the web app sends `top_k` and retrieval honors it
- [ ] Deleting a document removes it from the list, the lifetime count, and Qdrant
- [ ] Chat tokens arrive while the model is still generating; citations arrive once, on `done`
- [ ] `docker compose up`, migrate, and the three dev servers is enough for a second machine to sign up, upload a PDF, and get a cited answer
- [ ] CI runs lint and typecheck; the isolation and `429`-before-SSE checks are automated

**Still out of scope:** WhatsApp, semantic memory (mem0-style), email verification, per-token budgets, BM25 or a cross-encoder, GitHub/URL ingestion, text-to-speech, org tenancy, RBAC, and an admin UI. Product ends at V4.

---

## Local Development

Each package runs independently with `pnpm` (not a workspace).

```bash
# 1. Start Postgres + Qdrant
docker compose up -d

# 2. Backend (port 3001)
cd backend && cp .env.example .env && pnpm install
pnpm prisma generate && pnpm dev

# 3. Frontend (port 3000)
cd frontend && cp .env.example .env && pnpm install && pnpm dev

# 4. AI service (port 8000)
cd ai-service && source .venv/bin/activate
uvicorn app.main:app
```
