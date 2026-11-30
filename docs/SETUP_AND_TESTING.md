# Setup and Testing

This guide covers a local Windows setup (the verified path), the optional Supabase/PostgreSQL path, the automated test suite, and a manual end-to-end checklist.

---

## 1. Prerequisites

| Tool | Version used |
| --- | --- |
| Windows | 10/11 |
| Python | 3.11 |
| Node.js | 18+ (20 LTS recommended) |
| npm | 9+ |
| Git | Optional |

No API keys are required for the core demo. Gemini and Supabase are optional.

---

## 2. Backend setup

```powershell
cd "C:\Users\rprak\Downloads\ResearchPilot AI\backend"

# The repo already contains backend\venv. To recreate it:
py -3.11 -m venv venv
.\venv\Scripts\python.exe -m pip install --upgrade pip
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

Create the environment file:

```powershell
Copy-Item .env.example .env
notepad .env
```

Minimum useful configuration:

```dotenv
SECRET_KEY=generate-a-long-random-string
DATABASE_URL=
GEMINI_API_KEY=
```

`DATABASE_URL` empty means SQLite at `..\storage\researchpilot.db`.

Start the API:

```powershell
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Check:

```powershell
Invoke-RestMethod http://localhost:8000/api/health
```

Expected: `status: ok`, `database.connected: true`, `gemini.configured: false` (unless a key is set).

Swagger: **http://localhost:8000/docs**

---

## 3. Frontend setup

```powershell
cd "C:\Users\rprak\Downloads\ResearchPilot AI\frontend"
npm install
Copy-Item .env.example .env
npm run dev
```

Open **http://localhost:5173**.

The Vite proxy forwards `/api` to `http://localhost:8000`. If you use a different backend port or host, set `VITE_API_URL` in `frontend/.env`.

Production build:

```powershell
npm run build
npm run preview
```

The build is configured to use `@rollup/wasm-node` because native Rollup is blocked by Windows Application Control on this machine. Do not remove the `overrides` entry unless native Rollup works in your environment.

---

## 4. Demo account

```text
Email:    demo@researchpilot.ai
Password: demo1234
```

Or use the **Demo workspace** button on the login screen. The account is seeded at backend startup. Registration is also available.

---

## 5. Optional: Gemini

1. Create a key at https://aistudio.google.com/app/apikey.
2. Set it in `backend/.env`:

```dotenv
GEMINI_API_KEY=your-real-key
GEMINI_MODEL=gemini-2.5-flash
GEMINI_TIMEOUT_SECONDS=75
```

3. Restart the backend.
4. Verify in **Settings → Connection tests → Test Gemini** or:

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://localhost:8000/api/auth/demo
$headers = @{ Authorization = "Bearer $($login.access_token)" }
Invoke-RestMethod -Method Post -Uri http://localhost:8000/api/settings/test-gemini -Headers $headers
```

With Gemini enabled:

- planner, analyzer, comparison, gap and report synthesis can use Gemini;
- at most 8 papers are analyzed with Gemini per run;
- every analysis still records `analysis_method: "gemini"` and its `evidence_scope`;
- failures fall back to deterministic extraction and are logged.

Never commit `backend/.env`.

---

## 6. Optional: Supabase / PostgreSQL

### Managed database

1. Create a Supabase project.
2. In the SQL editor, run `supabase/schema.sql`.
3. Copy the pooled connection string and set:

```dotenv
DATABASE_URL=postgresql+psycopg://postgres.PROJECT_REF:PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres
```

4. Install the driver:

```powershell
.\venv\Scripts\python.exe -m pip install "psycopg[binary]>=3.2"
```

5. Restart the backend. `GET /api/health` should show `database.label = "Supabase PostgreSQL"` and `supabase.in_use = true` when `DATABASE_URL` points at PostgreSQL.

Notes:

- The backend creates missing tables automatically via SQLAlchemy. Running `schema.sql` first is recommended so the RLS policies exist.
- The backend uses a server-side connection. RLS protects direct Supabase client access; application queries also filter by `user_id`.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never put it in `VITE_*` variables.
- `SUPABASE_URL` and `SUPABASE_ANON_KEY` are only used for status display in the current release.
- pgvector is optional and not required by the current retrieval pipeline. A commented schema block is provided for future semantic re-ranking.

### Local PostgreSQL

The same `DATABASE_URL` works with a local PostgreSQL instance. Ensure the database exists and the user can create tables.

---

## 7. Automated tests

```powershell
cd backend
.\venv\Scripts\python.exe -m pytest tests -q
```

The tests use a temporary SQLite database and do not touch `storage/researchpilot.db`.

Coverage:

- health, auth guard, demo login, registration duplicate handling;
- cross-user data isolation;
- notes, deadlines, monitors, settings, dashboard;
- PDF upload -> PyMuPDF text extraction -> extractive analysis -> citation -> PDF download;
- research project creation, seven tracked agent tasks, status polling, deletion;
- report generation -> markdown -> PDF (`%PDF`) and DOCX (`PK`) downloads.

Expected result on this machine:

```text
22 passed
```

The exact count may grow as tests are added. Warnings from Starlette/anyio and PyMuPDF's SWIG bindings are harmless.

Frontend build verification:

```powershell
cd frontend
npm run build
```

Expected: Vite build succeeds and writes `frontend/dist`.

---

## 8. Manual end-to-end checklist

Use this after any significant change.

### Authentication

- [ ] Open `http://localhost:5173`.
- [ ] Sign in with the demo account.
- [ ] Refresh the page; the session is restored.
- [ ] Sign out; protected routes are no longer accessible.
- [ ] Register a second account and confirm it sees none of the demo user's data.

### Research workflow

- [ ] Open **Research Workspace → New research**.
- [ ] Enter a topic and start.
- [ ] Confirm the project appears in the left list and the agent pipeline shows live statuses.
- [ ] Confirm source telemetry appears (ok/error per source).
- [ ] Wait for completion. Confirm papers, analyses and gaps are persisted.
- [ ] Refresh the page; the same data remains.
- [ ] If a source is rate-limited, confirm the error is shown and the run still completes with other sources.

### Library and analysis

- [ ] Open **Paper Library**; search and filter.
- [ ] Open a paper; inspect abstract, metadata and analysis.
- [ ] Copy APA and IEEE citations.
- [ ] Download the stored/open-access PDF.
- [ ] Upload a text-layer PDF; confirm page count and full-text analysis.
- [ ] Upload a scanned PDF (or an image-only PDF); confirm a clear rejection message.
- [ ] Add a note to a paper, edit and delete it.

### Insights

- [ ] Open **AI Insights** for a completed project.
- [ ] Confirm evidence metrics, charts, comparison table, limitations, future directions and gap cards.
- [ ] Confirm gap cards are labeled suggestions and link to evidence.

### Reports

- [ ] Generate a report from the workspace or Reports page.
- [ ] Read the markdown report.
- [ ] Download PDF and DOCX.
- [ ] Open the PDF and DOCX in a viewer; check headings, tables, references and page footer.
- [ ] Delete the report and confirm files are removed.

### Schedule

- [ ] Create a deadline; confirm it appears and the countdown is correct.
- [ ] Mark it complete and reopen it.
- [ ] Create a publication monitor; run **Check now**.
- [ ] Confirm new papers are stored or a clear "no new papers"/error message is shown.
- [ ] Pause/resume and delete the monitor.

### Settings

- [ ] Update the profile and citation style; refresh and confirm persistence.
- [ ] Run **Test database**.
- [ ] Run **Test Gemini** with a key; confirm a clear result.
- [ ] Confirm no secret values appear in the network response.

---

## 9. Verified live run (this machine)

A real no-key run was executed against the public APIs on 29 November 2026:

| Field | Result |
| --- | --- |
| Topic | Retrieval augmented generation evaluation |
| Orchestrator | LangGraph `StateGraph` compiled successfully |
| Sources | arXiv ok (20), Crossref ok (20), Semantic Scholar rate-limited |
| Papers retrieved | 8 (all selected from arXiv) |
| Papers analyzed | 8 extractive (3 full-text, 5 abstract-only) |
| Gaps proposed | 5 evidence-linked suggestions |
| Report | Generated with 8 references |
| PDF | 12 pages, ~44 KB |
| DOCX | ~16 KB; opened in Microsoft Word as 14 pages / 6,285 words |
| Frontend downloads | Authenticated PDF and DOCX blob downloads verified in the browser |
| Runtime | ~10 seconds after warm-up |

This confirms the real workflow, persistence, extraction, gap generation and both report formats. The DOCX was additionally opened by Microsoft Word through COM automation, not only checked as a ZIP archive. Results vary with academic API availability.

---

## 10. Troubleshooting

### `ModuleNotFoundError` in the backend

Run commands from `backend` and use the venv interpreter:

```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### Port already in use

```powershell
Get-NetTCPConnection -LocalPort 8000
Stop-Process -Id <PID> -Force
```

For the frontend, Vite is configured with `strictPort: true`; stop the process using 5173 or change the port in `vite.config.js`.

### `npm run build` fails with a native Rollup error

Confirm `frontend/package.json` still contains:

```json
"overrides": { "rollup": "npm:@rollup/wasm-node@^4.34.0" }
```

and `@rollup/wasm-node` is installed. Delete `node_modules` and `package-lock.json`, then `npm install` again if the override was added after install.

### `lxml` / `python-docx` errors

This project intentionally does not use them. DOCX files are written with a pure-Python OOXML zip writer. Do not add `python-docx` unless your environment allows native `lxml`.

### LangGraph fallback message

If the backend logs that LangGraph could not be compiled, it will use the sequential fallback. Check the exception in the log. The fallback is intentional and runs the same agents. A common cause in restricted Windows environments is a blocked native dependency; the app still works.

### Semantic Scholar `429`

The free tier is rate-limited. The workflow continues with arXiv and Crossref. Add `SEMANTIC_SCHOLAR_API_KEY` for higher limits.

### arXiv returns 0 results

The arXiv query uses the full topic phrase in quotes, which can be too specific. Try a shorter topic, fewer keywords, or a broader year range. Crossref often returns results when arXiv does not.

### Gemini errors / quota

The analyzer falls back to extractive analysis per paper. Check the backend log for the exact error. Quota exhaustion does not fail the whole run.

### SQLite `database is locked`

The engine uses WAL and a 30-second busy timeout. Avoid running two backend processes against the same database. Stop duplicate Uvicorn processes.

### Scanned PDF rejected

This is intentional. The app requires a text layer and does not claim to OCR. Use a text-based PDF or run OCR externally, then upload the OCR'd PDF.

### Downloads fail in the browser

PDF/DOCX endpoints require the JWT header. The frontend uses an Axios blob download helper; a plain `<a href>` will not include the token. Use the in-app buttons.

### Scheduler not firing

APScheduler runs inside the FastAPI process. If the backend is stopped, reminders and monitors do not run. Start the backend and wait for the next interval; overdue deadline reminders are picked up on the next check.

### Docker

Docker files are provided as an optional deployment path but Docker is not installed on this machine, so they were not executed here. The verified path is the local venv + npm workflow.
