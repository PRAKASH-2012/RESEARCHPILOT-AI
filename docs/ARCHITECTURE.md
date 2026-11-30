# Architecture

ResearchPilot AI is a local-first, evidence-first research workspace. It combines a React SPA, a FastAPI backend, a real multi-agent orchestration graph, public academic APIs, PDF extraction, and deterministic report rendering.

The central rule is simple: **the system may report a failure or an absence of evidence, but it must not fabricate research content.**

---

## 1. System context

```text
┌─────────────────────────────────────────────────────────────────────┐
│ Browser                                                             │
│  React 18 + Vite + Tailwind + Recharts + Lucide                     │
│  - JWT in localStorage                                             │
│  - Axios API client with authenticated blob downloads               │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ /api (Vite proxy or VITE_API_URL)
┌───────────────────────────────▼─────────────────────────────────────┐
│ FastAPI                                                             │
│  Routers: auth, research, papers, analysis, insights, reports,      │
│           notes, deadlines, notifications, monitors, dashboard,     │
│           settings, health                                          │
│                                                                     │
│  Orchestrator (LangGraph StateGraph, sequential fallback)           │
│    Planner → Discovery → Analyzer → Comparison → Gap → Report       │
│                                                                     │
│  Services                                                           │
│    Gemini REST · arXiv · Semantic Scholar · Crossref                │
│    PyMuPDF extraction/chunking · citations · ReportLab PDF          │
│    custom OOXML DOCX writer · APScheduler automation                │
└───────────────┬───────────────────────────────┬─────────────────────┘
                │                               │
     ┌──────────▼──────────┐         ┌──────────▼─────────────┐
     │ SQLite (default)    │         │ Supabase PostgreSQL    │
     │ storage/*.db        │         │ optional, RLS schema   │
     └─────────────────────┘         └────────────────────────┘
```

---

## 2. Request lifecycle

1. The browser authenticates with `POST /api/auth/demo` or `/api/auth/login` and stores the JWT.
2. Axios adds `Authorization: Bearer <token>` to every request.
3. FastAPI resolves the current user in `app/api/deps.py`, then every query filters by `user_id`.
4. Starting research creates a `research_projects` row and seven `agent_tasks` rows, then schedules `Orchestrator.run(project_id)` on the running event loop.
5. The frontend polls `GET /api/research/{id}/status` every 4 seconds while the status is non-terminal.
6. On completion, the project, tasks, papers, analyses, comparison, gaps and report are already persisted. The UI reads them from `GET /api/research/{id}` and the other resource endpoints.

No agent message is simulated in the UI: agent task statuses, messages, outputs, source telemetry and errors are written to SQLite/PostgreSQL by the backend.

---

## 3. Multi-agent workflow

### Graph

```
                 ┌────────────┐
                 │  Planner   │
                 └─────┬──────┘
                       ▼
                 ┌────────────┐
                 │ Discovery  │
                 └─────┬──────┘
             papers?   │
          ┌────────────┴────────────┐
          │ yes                     │ no
          ▼                         │
   ┌────────────┐                   │
   │  Analyzer  │                   │
   └─────┬──────┘                   │
         ▼                          │
   ┌────────────┐                   │
   │ Comparison │                   │
   └─────┬──────┘                   │
         ▼                          │
   ┌────────────┐                   │
   │    Gap     │                   │
   └─────┬──────┘                   │
         └────────────┬────────────┘
                      ▼
                ┌────────────┐
                │   Report   │
                └────────────┘
```

The real graph is built with `langgraph.graph.StateGraph` in `backend/app/agents/orchestrator.py`. If LangGraph cannot be imported or compiled, the orchestrator logs the failure and executes the same agent nodes sequentially. The conditional skip is preserved: when discovery returns zero papers, analyzer/comparison/gap are not run, their tasks are marked `skipped`, and the report explicitly records that no evidence was retrieved.

Each graph node is wrapped by `_node`, which:

- marks the corresponding `agent_tasks` row as `running`;
- executes the agent;
- retries transient failures once (except Report Generation);
- persists a completion message and output, or a failure message/error;
- updates the project status/progress.

A top-level failure marks the project `failed`, records the error, and creates an in-app notification.

### Agents

| Agent | Responsibility | Evidence behavior |
| --- | --- | --- |
| **Planner** | Builds research questions, search queries, strategy and scope from the topic, keywords, years and objective. | Gemini when configured; deterministic template otherwise. |
| **Discovery** | Queries arXiv, Semantic Scholar and Crossref concurrently, normalizes records, deduplicates by title/DOI, ranks by keyword overlap, recency and citations. | Records per-source status/count/error. Partial failure is visible. |
| **Analyzer** | Analyzes up to 8 papers with Gemini, all papers extractively. Downloads at most 3 open-access PDFs per run. | Each analysis stores `analysis_method` (`gemini`/`extractive`) and `evidence_scope` (`full_text`/`abstract`). Missing fields become `Not stated in the available text.` |
| **Comparison** | Builds a cross-paper table and narrative from analyzed fields; does not rank papers by incomparable metrics. | Deterministic from stored analyses; optional Gemini narrative is labeled. |
| **Gap** | Proposes gaps only from cited limitations/future scope. | Every gap stores `evidence` with paper IDs, titles and limitation text; `confidence` is `suggested`. |
| **Report** | Composes markdown sections, references, source telemetry and limitations, then renders PDF/DOCX. | Uses stored papers/analyses/comparison/gaps. Optional Gemini synthesis is labeled. |
| **Orchestrator** | Runs the graph, retries, persists progress, marks skipped steps, sends completion/failure notifications. | Never hides a failed step. |

### Retrieval details

- **arXiv**: Atom API, query built from the topic plus up to 3 keywords, filtered by year range.
- **Semantic Scholar**: Graph API `/paper/search`, optional API key for higher limits.
- **Crossref**: REST `/works` with query, year filters and optional polite-pool `mailto`.
- Up to 40 records per source are requested (at least 20); duplicates are merged by normalized title and DOI. The best abstract, author list, citation count, PDF URL, DOI, venue and year are retained.
- Relevance score: `0.58 × keyword overlap + 0.27 × recency + 0.15 × log-scaled citations`.
- The final set is capped at the project's `target_papers` (1–30).

### PDF handling

- Uploads are validated by extension, `%PDF` signature and size (default 25 MB).
- PyMuPDF extracts text page by page.
- A PDF with too little extractable text is treated as scanned/no text layer and rejected with a clear `422` message. The app does not pretend OCR happened.
- Full text is cleaned and chunked; only selected excerpts (max 8 chunks) are sent to Gemini, never the entire oversized document.
- Uploaded PDFs are always read locally. External PDF downloads are bounded to 3 per workflow run; other papers fall back to their abstract.
- Stored paths are checked against the configured upload/report directories before deletion or download.

---

## 4. Data model

All primary keys are 32-character hex strings. Timestamps are stored as naive UTC and serialized with a `Z` suffix.

```text
users
  id, email, password_hash, full_name, citation_format,
  notification_prefs, is_active, created_at

research_projects
  id, user_id → users, title, topic, domain, keywords, year_from, year_to,
  target_papers, objective, citation_format, status, progress,
  plan, comparison, sources_status, errors, error, created_at, updated_at

papers
  id, user_id → users, project_id → research_projects (nullable),
  monitor_id, fingerprint, title, authors, abstract, year, source,
  external_id, doi, url, pdf_url, pdf_path, venue, citation_count,
  relevance_score, is_saved, is_analyzed, created_at
  unique (user_id, project_id, fingerprint)

paper_analysis
  id, user_id, paper_id → papers (unique), objective, problem_statement,
  methodology, technologies, dataset, results, limitations, future_scope,
  summary, key_contributions, evidence_scope, analysis_method, model,
  chunks_used, created_at, updated_at

research_notes
  id, user_id, project_id?, paper_id?, title, content, tags,
  created_at, updated_at

citations
  id, user_id, paper_id, project_id?, format, text, created_at

research_gaps
  id, user_id, project_id, title, description, evidence,
  supporting_limitations, suggested_direction, confidence, created_at

agent_tasks
  id, user_id, project_id, agent_name, status, progress, message, output,
  error, sequence, started_at, finished_at

deadlines
  id, user_id, project_id?, title, description, due_at, reminder_minutes,
  status, notified_at, created_at

notifications
  id, user_id, type, title, message, link, is_read, created_at

research_monitors
  id, user_id, topic, keywords, domain, year_from, year_to, active,
  interval_minutes, last_checked_at, last_seen, created_at

reports
  id, user_id, project_id, title, summary, content_markdown,
  pdf_path, docx_path, citations_count, created_at
```

### SQLite vs Supabase

- Default: `storage/researchpilot.db` with WAL, foreign keys and a 30-second busy timeout.
- Optional: set `DATABASE_URL` to PostgreSQL/Supabase and install `psycopg[binary]`.
- `supabase/schema.sql` contains the canonical schema, indexes and RLS policies.
- The backend connects with a server-side connection string. Application queries always filter by `user_id`; RLS is defense-in-depth for direct Supabase client access. The service-role key is never sent to the browser.

---

## 5. Report generation

1. The report agent loads the project, papers ordered by relevance, analyses, gaps and comparison.
2. It builds markdown sections: executive summary, scope/method, evidence overview, per-paper findings, comparison, methodology, potential gaps, future scope, references and an appendix with source telemetry and known limitations.
3. If Gemini is configured, a bounded synthesis prompt is used and explicitly labeled. Otherwise deterministic synthesis is used.
4. `report_service.generate_report_files` renders:
   - **PDF** with ReportLab (paragraph styles, tables, page numbers, wrapped text);
   - **DOCX** with a custom `zipfile`-based OOXML writer, avoiding native `python-docx`/`lxml` dependencies.
5. Paths, citation count and markdown are persisted in `reports`; downloads are authenticated and directory-checked.

References are generated from stored metadata in APA or IEEE. Internal labels `[P1]…[Pn]` provide traceability between the narrative, comparison table, gaps and reference list.

---

## 6. Automation

APScheduler runs inside the FastAPI lifespan:

| Job | Cadence | Behavior |
| --- | --- | --- |
| Deadline reminders | Every 5 minutes (configurable) | Finds active deadlines whose reminder window has arrived and whose `notified_at` is empty; creates an in-app notification. |
| Publication monitors | Every 15 minutes by default (`MONITOR_SCAN_INTERVAL_MINUTES`) | For each active monitor whose own interval has elapsed (default 60 minutes), queries the three sources, deduplicates against `last_seen` and the user's library, stores new papers, and notifies. |

Both jobs only run while the backend process is alive. The UI states this explicitly. On the next startup, overdue deadlines are picked up again.

---

## 7. Security model

- **Passwords**: PBKDF2-HMAC-SHA256, 240,000 iterations, per-user random salt.
- **Tokens**: PyJWT HS256, configurable expiry (default 7 days), `sub` = user ID.
- **Isolation**: every owned-resource query includes `user_id`; IDs alone are never sufficient.
- **Uploads**: filename sanitization, PDF signature check, size cap, text-layer check, storage path confinement.
- **Downloads**: authenticated; report/PDF paths must resolve inside configured directories.
- **Secrets**: Gemini/Supabase keys are read from environment files on the server and never serialized to API responses.
- **CORS**: localhost dev origins plus `FRONTEND_ORIGIN`.
- **Errors**: unhandled exceptions return a generic message with a request ID; stack traces stay in server logs.

Production hardening still needed: HTTPS, rate limiting, email verification, password reset, refresh-token rotation, a managed secret store, and a stricter CSP.

---

## 8. Failure behavior

| Situation | Behavior |
| --- | --- |
| One academic API fails | Other sources continue; failure is stored in `sources_status` and shown in the UI/report. |
| All sources fail / zero papers | Analyzer, comparison and gap tasks are skipped; report documents the empty evidence base; no fake findings. |
| Gemini key absent | Planner/analyzer/comparison/gap/report use deterministic extractive logic; labels say so. |
| Gemini call fails | The affected analysis falls back to extractive content and logs a warning; the run continues. |
| PDF download fails | Analysis falls back to the abstract and records `abstract` scope. |
| Scanned PDF upload | Rejected with `422` and an explicit text-layer message. |
| Report rendering fails | The API returns `500` with the rendering error; the project remains inspectable. |
| Workflow node fails twice | Task marked failed, project marked failed, error persisted, notification sent. |
| LangGraph unavailable | Sequential fallback runs the same nodes and persists the same tasks. |

---

## 9. Frontend structure

- `src/services/api.js`: Axios base URL, JWT interceptor, normalized error messages, authenticated blob download.
- `src/context/AuthContext.jsx`: login/register/demo/logout and session restoration.
- `src/context/ToastContext.jsx`: global toast notifications.
- `src/components`: layout, sidebar, navbar, modal, status badges, charts, paper cards, agent status, markdown renderer, empty/error/loading states.
- `src/pages`: Dashboard, Workspace, Library, Analysis, Insights, Reports, Schedule, Settings, Login, NotFound.
- Design system: dark charcoal surfaces, gold accents, glassmorphism, custom `index.css` utility classes and Tailwind theme extensions.

All page data comes from API calls. No page ships with hardcoded research results or fake metrics.

---

## 10. Known environment limitations

- LangGraph compiled and executed successfully in the verified local run. The sequential fallback remains available for environments where LangGraph cannot import or compile; both paths use the same agent nodes and persist the same task records.
- Native Rollup is also blocked on this machine; `frontend/package.json` overrides Rollup with `@rollup/wasm-node` so production builds succeed.
- `python-docx`/`lxml` are blocked; DOCX output uses a dependency-free OOXML writer instead.
- Docker files are provided for convenience but Docker is not installed on this machine, so the local verified path is the venv + npm workflow.
