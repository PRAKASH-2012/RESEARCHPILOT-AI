# API Reference

Base URL: **`http://localhost:8000/api`**

Interactive OpenAPI docs: **`http://localhost:8000/docs`** · ReDoc: **`http://localhost:8000/redoc`**

All endpoints except `POST /auth/register`, `POST /auth/login`, `POST /auth/demo` and `GET /api/health` require:

```http
Authorization: Bearer <access_token>
```

Datetimes are UTC ISO-8601 strings with a `Z` suffix. IDs are 32-character hex strings. Errors use FastAPI's standard shape:

```json
{ "detail": "Human-readable message." }
```

---

## Authentication

### `POST /auth/register`

```json
{
  "email": "researcher@example.com",
  "password": "at-least-8-characters",
  "full_name": "Ada Researcher"
}
```

Returns:

```json
{
  "access_token": "eyJ...",
  "token_type": "bearer",
  "user": {
    "id": "…",
    "email": "researcher@example.com",
    "full_name": "Ada Researcher",
    "citation_format": "APA",
    "notification_prefs": { "in_app": true, "deadlines": true, "new_papers": true },
    "created_at": "2026-11-29T10:00:00Z"
  }
}
```

### `POST /auth/login`

```json
{ "email": "demo@researchpilot.ai", "password": "demo1234" }
```

### `POST /auth/demo`

No body. Returns a token for the seeded demo account. The account is created at startup if missing.

### `GET /auth/me`

Returns the current user profile.

### `PUT /auth/profile`

```json
{
  "full_name": "Demo Researcher",
  "citation_format": "IEEE",
  "notification_prefs": { "in_app": true, "deadlines": false, "new_papers": true }
}
```

`citation_format` is `APA` or `IEEE`. Notification keys are limited to `in_app`, `deadlines`, `new_papers`.

---

## Research projects

### `POST /research/start`

Creates a project and schedules the multi-agent workflow.

```json
{
  "topic": "Retrieval-augmented generation evaluation for scientific literature review",
  "domain": "Artificial Intelligence",
  "keywords": "retrieval-augmented generation, evaluation, scientific literature",
  "year_from": 2020,
  "year_to": 2026,
  "target_papers": 8,
  "objective": "Compare evaluation practices and identify evidence-linked limitations.",
  "citation_format": "APA",
  "auto_start": true
}
```

`keywords` accepts a comma-separated string or an array. `target_papers` is 1–30. Returns `201`:

```json
{
  "project": { "id": "…", "status": "queued", "progress": 0, "counts": { "papers": 0, "analyzed": 0, "gaps": 0, "reports": 0, "notes": 0 }, "…": "…" },
  "launched": true,
  "message": "Research workflow started."
}
```

### `GET /research?limit=20`

Returns the current user's projects, newest first, with counts.

### `GET /research/{project_id}`

Returns the complete project workspace:

```json
{
  "project": { "…": "…", "plan": {}, "comparison": {}, "sources_status": {} },
  "tasks": [ { "agent_name": "Research Planner", "status": "completed", "message": "…", "output": {} } ],
  "papers": [ { "id": "…", "title": "…", "source": "Crossref", "is_analyzed": true } ],
  "analyses": [ { "paper_id": "…", "analysis_method": "extractive", "evidence_scope": "abstract" } ],
  "gaps": [ { "title": "…", "evidence": [ { "paper_id": "…", "title": "…", "limitation": "…" } ], "confidence": "suggested" } ],
  "reports": [ { "id": "…", "title": "…", "has_pdf": true, "has_docx": true } ],
  "active_runs": 0
}
```

### `GET /research/{project_id}/status`

Poll this while the project is running.

```json
{
  "id": "…",
  "status": "analyzing",
  "progress": 54,
  "error": null,
  "errors": [],
  "sources_status": {
    "arXiv": { "status": "ok", "count": 12, "error": null },
    "Semantic Scholar": { "status": "error", "count": 0, "error": "rate limit reached" },
    "Crossref": { "status": "ok", "count": 20, "error": null }
  },
  "plan": { "research_questions": [], "search_queries": [], "strategy": "" },
  "comparison": {},
  "counts": { "papers": 8, "analyzed": 3, "gaps": 0, "reports": 0, "notes": 0 },
  "tasks": [ { "agent_name": "Paper Discovery", "status": "completed", "progress": 38 } ],
  "is_running": true,
  "report_id": null,
  "updated_at": "2026-11-29T10:01:00Z"
}
```

Terminal statuses are `completed` and `failed`. Running statuses are `queued`, `running`, `planning`, `discovering`, `analyzing`, `comparing`, `gapping`, `reporting`.

### `DELETE /research/{project_id}`

Deletes a non-running project, its papers, analyses, gaps, citations, reports and generated files. Returns `{ "deleted": true, "id": "…" }`.

---

## Paper library

### `GET /papers`

Query parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `q` | string | Title, abstract, authors or venue (case-insensitive) |
| `project_id` | string | Must belong to the user |
| `monitor_id` | string | Filter monitor-discovered papers |
| `source` | string | `arXiv`, `Semantic Scholar`, `Crossref`, `upload` |
| `year_from`, `year_to` | int | Publication year bounds |
| `saved` | bool | Saved-only |
| `analyzed` | bool | Analyzed-only |
| `sort` | string | `recent`, `relevance`, `year`, `citations`, `title` |
| `limit` | int | 1–100 (default 50) |
| `offset` | int | Default 0 |

```json
{
  "items": [
    {
      "id": "…",
      "project_id": "…",
      "monitor_id": null,
      "title": "…",
      "authors": ["…"],
      "abstract": "…",
      "year": 2024,
      "source": "Crossref",
      "external_id": "…",
      "doi": "10.…",
      "url": "https://…",
      "pdf_url": "https://…",
      "has_pdf": true,
      "venue": "…",
      "citation_count": 42,
      "relevance_score": 0.81,
      "is_saved": false,
      "is_analyzed": true,
      "created_at": "2026-11-29T10:00:00Z"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0,
  "facets": { "sources": ["Crossref"], "years": [2024] }
}
```

### `POST /papers/upload`

`multipart/form-data`:

| Field | Required | Notes |
| --- | --- | --- |
| `file` | yes | PDF, max `MAX_PDF_MB` (default 25 MB), must have a text layer |
| `project_id` | no | Attach to a project |
| `title` | no | Defaults to PDF metadata or filename |

Returns `201` with `paper`, `analysis`, `pages` and a message. Scanned PDFs return `422` with a clear text-layer explanation. Duplicate fingerprints return `409`.

### `GET /papers/{paper_id}`

Returns `paper`, `analysis` (or `null`), `notes`, a formatted `citation` and the related `project`.

### `POST /papers/{paper_id}/save`

```json
{ "saved": true }
```

### `GET /papers/{paper_id}/citation?format=APA`

`format` is `APA` or `IEEE`. Returns `{ "paper_id": "…", "format": "APA", "text": "…" }`. The first request for a format stores a citation record.

### `GET /papers/{paper_id}/pdf`

Returns the stored upload or downloads the open-access PDF. Requires the bearer token. Returns `404` when no PDF is available.

### `DELETE /papers/{paper_id}`

Deletes the paper, its analysis/citations/notes (cascade) and any uploaded file.

---

## Analysis

### `GET /analysis?project_id=…`

Lists stored analyses for the user, optionally scoped to a project.

```json
{
  "items": [
    {
      "paper": { "id": "…", "title": "…", "source": "Crossref", "year": 2024 },
      "analysis": {
        "id": "…",
        "paper_id": "…",
        "summary": "…",
        "problem_statement": "…",
        "methodology": "…",
        "technologies": ["…"],
        "dataset": "…",
        "results": "…",
        "limitations": ["…"],
        "future_scope": "…",
        "key_contributions": ["…"],
        "evidence_scope": "full_text",
        "analysis_method": "extractive",
        "model": null,
        "chunks_used": 4,
        "created_at": "…",
        "updated_at": "…"
      }
    }
  ],
  "total": 1
}
```

### `GET /analysis/{paper_id}`

Returns `{ "paper": {…}, "analysis": {…} }`. `404` if the paper is not analyzed.

### `POST /analysis/{paper_id}?allow_download=true`

Runs or re-runs analysis. `allow_download` defaults to `true`. Uploaded PDFs are always read locally. Returns:

```json
{
  "paper": { "…": "…" },
  "analysis": { "…": "…" },
  "message": "Analyzed from the uploaded PDF full text."
}
```

---

## Insights

### `GET /insights/{project_id}`

```json
{
  "project": { "…": "…" },
  "evidence_base": {
    "retrieved_papers": 8,
    "analyzed_papers": 8,
    "full_text_analyses": 2,
    "abstract_only_analyses": 6,
    "gemini_analyses": 0,
    "extractive_analyses": 8,
    "source_counts": [{ "source": "Crossref", "count": 8 }],
    "year_counts": [{ "year": 2024, "count": 2 }],
    "most_cited": [{ "id": "…", "label": "P1", "title": "…", "citation_count": 120, "year": 2023 }],
    "sources_status": { "arXiv": { "status": "ok", "count": 0, "error": null } }
  },
  "trends": {
    "by_year": [{ "year": 2024, "count": 2 }],
    "by_source": [{ "source": "Crossref", "count": 8 }],
    "technologies": [{ "term": "RAG", "papers": ["P1", "P2"], "count": 2 }]
  },
  "methodology_comparison": {
    "table": [],
    "narrative": "…",
    "generated_by": "deterministic",
    "observations": [],
    "papers": []
  },
  "common_limitations": [
    { "text": "…", "papers": [{ "label": "P1", "paper_id": "…" }], "count": 1 }
  ],
  "gaps": [ { "title": "…", "description": "…", "evidence": [], "confidence": "suggested" } ],
  "future_directions": [
    { "label": "P1", "paper_id": "…", "text": "…" },
    { "label": "suggestion", "paper_id": null, "text": "…", "source": "gap_agent" }
  ],
  "disclosure": {
    "evidence_based": "…",
    "ai_generated": "…",
    "empty_state": null
  }
}
```

---

## Reports

### `POST /reports/generate`

```json
{ "project_id": "…" }
```

The project must not be running. Returns the full report object with `content_markdown`, `has_pdf`, `has_docx`, `citations_count` and download URLs.

### `GET /reports?project_id=…`

Lists reports with `project_title`.

### `GET /reports/{report_id}`

Returns `{ "report": { …, "content_markdown": "…" }, "project": { "id": "…", "title": "…" } }`.

### `GET /reports/{report_id}/download?format=pdf`

`format` is `pdf` or `docx`. Requires the bearer token. Returns the file with `Content-Disposition: attachment`. Files are checked against the configured report directory.

### `DELETE /reports/{report_id}`

Deletes the report row and generated files.

---

## Notes

### `POST /notes`

```json
{
  "title": "Evaluation concern",
  "content": "The benchmark excludes multilingual queries.",
  "project_id": "…",
  "paper_id": null,
  "tags": ["evaluation"]
}
```

### `GET /notes?project_id=…&paper_id=…`

Returns `{ "items": [...], "total": n }`.

### `PUT /notes/{note_id}`

```json
{ "title": "Updated title", "content": "Updated content", "tags": [] }
```

### `DELETE /notes/{note_id}`

Returns `{ "deleted": true, "id": "…" }`.

---

## Deadlines

### `POST /deadlines`

```json
{
  "title": "Submit literature review",
  "description": "Internal deadline",
  "due_at": "2026-12-15T17:00:00Z",
  "reminder_minutes": 1440,
  "project_id": null
}
```

`reminder_minutes` is 0–43200. Returns `201` with `is_overdue` and `is_upcoming`.

### `GET /deadlines`

Returns `{ "items": [...], "total": n, "upcoming": n, "overdue": n }`.

### `PUT /deadlines/{deadline_id}`

Any of `title`, `description`, `due_at`, `reminder_minutes`, `status` (`active`/`completed`). Completing a deadline clears its pending reminder behavior.

### `DELETE /deadlines/{deadline_id}`

Deletes the deadline.

---

## Publication monitors

### `POST /monitors`

```json
{
  "topic": "Graph neural networks for drug discovery",
  "keywords": "GNN, molecular, ADMET",
  "domain": "Cheminformatics",
  "year_from": 2023,
  "year_to": 2026,
  "interval_minutes": 60
}
```

`interval_minutes` is 15–10080. The background scanner runs every 15 minutes by default (`MONITOR_SCAN_INTERVAL_MINUTES`) and respects each monitor's own interval.

### `GET /monitors`

Lists monitors for the current user.

### `PUT /monitors/{monitor_id}`

```json
{ "active": false, "interval_minutes": 180 }
```

### `POST /monitors/{monitor_id}/check`

Runs an immediate real search, deduplicates against `last_seen` and the user's library, stores new papers and returns:

```json
{
  "monitor": { "…": "…" },
  "new_papers": 2,
  "papers": [{ "id": "…", "title": "…" }],
  "errors": []
}
```

### `DELETE /monitors/{monitor_id}`

Deletes the monitor. Papers already stored are retained.

---

## Notifications

### `GET /notifications`

```json
{
  "items": [
    {
      "id": "…",
      "type": "project",
      "title": "Research complete",
      "message": "…",
      "link": "/workspace?project=…",
      "is_read": false,
      "created_at": "…"
    }
  ],
  "unread": 1
}
```

### `POST /notifications/read`

```json
{ "ids": ["…"], "mark_all": false }
```

With `mark_all: true`, all unread notifications are marked read.

### `DELETE /notifications/{notification_id}`

Deletes a notification.

---

## Dashboard and settings

### `GET /dashboard`

Returns `metrics`, `charts` (monthly discoveries, years, sources), `recent_projects`, `agent_status`, `deadlines`, `activity`, `recent_papers` and `notifications`. All values are computed from the current user's rows.

### `GET /settings/status`

Returns integration status without secrets: Gemini configured/model/mode, database label/connection/Supabase flags, research API configuration flags, scheduler state and storage paths/limit.

### `PUT /settings/profile`

Same body as `PUT /auth/profile`.

### `POST /settings/test-gemini`

Makes a minimal live Gemini request. Returns `{ "ok": bool, "message": "…" }` (or an error status when the call fails). Requires `GEMINI_API_KEY`.

### `POST /settings/test-database`

Runs `SELECT 1` and returns `{ "ok": bool, "label": "…", "message": "…" }`.

---

## Health

### `GET /api/health`

```json
{
  "status": "ok",
  "version": "1.0.0",
  "database": { "label": "SQLite (local fallback)", "connected": true },
  "gemini": { "configured": false, "model": "gemini-2.5-flash", "mode": "extractive" },
  "supabase": { "configured": false, "in_use": false },
  "scheduler": { "running": true },
  "active_research_runs": 0,
  "storage": { "root": "…", "uploads": "…", "reports": "…" }
}
```

`status` is `degraded` if the database check fails.

---

## PowerShell quick examples

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/auth/demo
$headers = @{ Authorization = "Bearer $($login.access_token)" }

# Start a research project
$body = @{
  topic = "Retrieval augmented generation evaluation"
  domain = "Artificial Intelligence"
  target_papers = 8
  auto_start = $true
} | ConvertTo-Json
$start = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/research/start `
  -Headers $headers -ContentType "application/json" -Body $body

# Poll status
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/research/$($start.project.id)/status" -Headers $headers

# Authenticated report download
Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/reports/REPORT_ID/download?format=pdf" `
  -Headers $headers -OutFile report.pdf
```
