# ResearchPilot AI

**Autonomous, evidence-first research workspace.** ResearchPilot AI plans a literature review, retrieves real papers from arXiv, Semantic Scholar and Crossref, analyzes accessible PDFs or abstracts, compares methods, proposes evidence-linked research gaps, and generates citation-backed PDF and DOCX reports.

Built for a local-first hackathon demo: React + Vite + Tailwind on the frontend, FastAPI + SQLAlchemy on the backend, optional Gemini and Supabase integrations, and a deterministic extractive fallback so the workflow still works without any API keys.

---

## What works without credentials

| Capability | No API key | With `GEMINI_API_KEY` |
| --- | --- | --- |
| Multi-agent research workflow | Yes | Yes |
| Paper discovery (arXiv, Semantic Scholar, Crossref) | Yes | Yes |
| PDF upload, text extraction, chunking | Yes | Yes |
| Paper analysis | Deterministic extractive analysis | Gemini-assisted structured analysis |
| Comparison and gap proposals | Deterministic, evidence-linked | Gemini-assisted with evidence links |
| PDF + DOCX report generation | Yes | Yes |
| Publication monitors and deadline reminders | Yes | Yes |

The app never invents papers or dashboard statistics. If a source fails, the source telemetry records the failure. If no papers are found, downstream analysis is skipped and the report states that no evidence was retrieved. Gap statements are explicitly labeled as **suggestions derived from cited limitations, not verified novelty claims**.

---

## Quick start (Windows, local)

### 1. Backend

```powershell
cd "C:\Users\rprak\Downloads\ResearchPilot AI\backend"
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

The repository already contains a working virtual environment at `backend\venv`. To recreate it on another machine:

```powershell
cd backend
py -3.11 -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

Open **http://localhost:8000/docs** for Swagger and **http://localhost:8000/api/health** for integration status.

### 2. Frontend

```powershell
cd "C:\Users\rprak\Downloads\ResearchPilot AI\frontend"
npm install
npm run dev
```

Open **http://localhost:5173**.

### 3. Sign in

Use the seeded demo account:

```text
Email:    demo@researchpilot.ai
Password: demo1234
```

The login page also has a **Demo workspace** button. You can create additional local accounts with the registration form.

### 4. Run the first research project

1. Open **Research Workspace** and choose **New research**.
2. Enter a topic, domain, keywords, year range and target paper count.
3. Submit. The project page polls the backend and shows each agent's live status.
4. Inspect retrieved papers under **Evidence**, then **Comparison**, **Notes**, **Reports**, and **AI Insights**.
5. Generate a report and download the PDF or DOCX.

A typical no-key run with 8 target papers takes roughly 20–90 seconds depending on academic API latency. With Gemini configured, analysis is slower because each selected paper receives an AI call.

---

## Configuration

### Backend environment

Copy `backend/.env.example` to `backend/.env` and edit only what you need. All values are optional for the local demo.

```dotenv
# Required for a non-demo deployment: set a long random value.
SECRET_KEY=replace-with-a-long-random-string

# Empty DATABASE_URL -> SQLite at storage/researchpilot.db
DATABASE_URL=

# Optional AI analysis. Without it the app runs in extractive mode.
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# Optional academic API improvements.
SEMANTIC_SCHOLAR_API_KEY=
CROSSREF_MAILTO=you@example.com

# Optional Supabase status display / managed PostgreSQL.
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

SCHEDULER_ENABLED=true
MONITOR_SCAN_INTERVAL_MINUTES=15
MONITOR_INTERVAL_MINUTES=60
DEADLINE_CHECK_INTERVAL_MINUTES=5
MAX_PDF_MB=25
```

`SUPABASE_SERVICE_ROLE_KEY` is **server-only**. The frontend receives configuration status, never secret values. `.env` files are ignored by git.

### Frontend environment

`frontend/.env.example` documents `VITE_API_URL`. Leave it empty for the Vite proxy:

```text
/api  ->  http://localhost:8000
```

For a deployed backend, set:

```dotenv
VITE_API_URL=https://your-backend.example.com/api
```

### Vercel deployment

Deploy `backend` and `frontend` as separate Vercel projects. Set the backend
framework to **FastAPI** and Python to **3.12**; configure `DATABASE_URL` with
a managed PostgreSQL connection, a strong `SECRET_KEY`, `ENVIRONMENT=production`,
`FRONTEND_ORIGIN` to the frontend's HTTPS origin, and
`SCHEDULER_ENABLED=false`. The frontend uses the Vite preset and sets
`VITE_API_URL` to the backend URL ending in `/api`.

Vercel's function filesystem is temporary. The backend stores files under
`/tmp/researchpilot` there, so uploaded PDFs and generated reports,
presentations, and diagrams are not durable across function instances.
Database records persist in PostgreSQL; use durable object storage for files
and an external scheduler for background monitoring in a production deployment.

### Database choices

| Mode | Configuration | Notes |
| --- | --- | --- |
| Local SQLite (default) | `DATABASE_URL=` | Zero setup. Data lives in `storage/researchpilot.db`. |
| PostgreSQL / Supabase | `DATABASE_URL=postgresql+psycopg://...` | Install `psycopg[binary]`. Run `supabase/schema.sql` for the reference schema and RLS. |

The backend calls `Base.metadata.create_all()` at startup and seeds the demo user. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model.

---

## Feature tour

### Dashboard
Real aggregates from persisted data: project/paper/analysis/gap/report counts, monthly discovery chart, publication-year chart, source mix, recent projects, agent activity, deadlines and recent papers.

### Research Workspace
- Starts the real multi-agent workflow.
- Live agent pipeline with persisted status, progress and messages.
- Research plan (questions, queries, strategy).
- Source telemetry for arXiv, Semantic Scholar and Crossref.
- Retrieved evidence, evidence-linked gaps, comparison table, notes and reports.
- Polls only while the project is running.

### Paper Library
- Search and filter by project, source, saved/analyzed state.
- Upload PDFs (text-layer validation, 25 MB limit, duplicate detection).
- Analyze, re-analyze, save, cite (APA/IEEE), download the stored/open-access PDF, add notes, delete.
- Scanned PDFs without a text layer are rejected with a clear error rather than silently producing empty analysis.

### Paper Analysis
Structured extraction of summary, problem, methodology, technologies, dataset, results, limitations, future scope and stated contributions. Every record shows its **analysis method** (`gemini` or `extractive`) and **evidence scope** (`full_text` or `abstract`).

### AI Insights
- Evidence-base metrics and explicit disclosure of what is evidence-based vs suggested.
- Publication-year and source charts.
- Cross-paper methodology comparison.
- Recurring technologies and most-cited papers.
- Common author-reported limitations with paper links.
- Future directions split into **author-stated** and **gap-agent suggestion**.
- Evidence-linked gap cards with a visible "not verified novelty" warning.

### Reports
- Deterministic markdown composition from stored evidence, with optional labeled Gemini synthesis.
- PDF via ReportLab and DOCX via a dependency-free OOXML writer.
- Full report reader, PDF/DOCX downloads, deletion.
- Reference list in APA or IEEE with internal `[P1]` traceability labels.

### Schedule & Monitoring
- Deadline CRUD with reminders and completion state.
- Publication monitors that query the three academic sources, deduplicate against the library, store genuinely new papers and create notifications.
- APScheduler jobs run while the FastAPI process is alive.

### Settings
Profile, default citation style, notification preferences, Gemini/database connection tests, source configuration status, scheduler status and storage paths. Secrets are never returned.

---

## Architecture at a glance

```text
React SPA (Vite, Tailwind, Recharts, Lucide)
        │  Axios + JWT, authenticated blob downloads
        ▼
FastAPI /api
        │
        ├── Auth / papers / notes / deadlines / notifications / monitors / reports / dashboard
        │
        ├── Orchestrator (LangGraph StateGraph, sequential fallback)
        │      Planner -> Discovery -> Analyzer -> Comparison -> Gap -> Report
        │
        ├── Services: Gemini REST, arXiv, Semantic Scholar, Crossref,
        │              PyMuPDF extraction/chunking, citations, PDF/DOCX rendering
        │
        └── SQLAlchemy 2.0 -> SQLite (default) or Supabase PostgreSQL
```

Key design choices:

- **Evidence before prose.** Analyses are stored per paper; reports are assembled from stored records, not regenerated from memory.
- **Honest failure.** Source errors, abstract-only analyses, skipped steps and empty result sets are surfaced in the UI and report.
- **Bounded AI calls.** At most 8 papers per run use Gemini; all papers receive extractive analysis. Only up to 3 open-access PDFs are downloaded per run.
- **No client secrets.** Gemini and Supabase service keys stay in the backend environment.
- **User isolation.** Every query filters by `user_id`; Supabase RLS is documented as defense-in-depth.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full workflow, data model and failure behavior.

---

## API overview

Base URL: `http://localhost:8000/api`. Interactive docs: `http://localhost:8000/docs`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/demo`, `GET /auth/me`, `PUT /auth/profile` |
| Research | `GET /research`, `POST /research/start`, `GET /research/{id}`, `GET /research/{id}/status`, `DELETE /research/{id}` |
| Papers | `GET /papers`, `POST /papers/upload`, `GET /papers/{id}`, `POST /papers/{id}/save`, `DELETE /papers/{id}`, `GET /papers/{id}/pdf`, `GET /papers/{id}/citation` |
| Analysis | `GET /analysis`, `GET /analysis/{paper_id}`, `POST /analysis/{paper_id}` |
| Insights | `GET /insights/{project_id}` |
| Reports | `POST /reports/generate`, `GET /reports`, `GET /reports/{id}`, `GET /reports/{id}/download?format=pdf\|docx`, `DELETE /reports/{id}` |
| Notes | `GET /notes`, `POST /notes`, `PUT /notes/{id}`, `DELETE /notes/{id}` |
| Deadlines | `GET /deadlines`, `POST /deadlines`, `PUT /deadlines/{id}`, `DELETE /deadlines/{id}` |
| Monitors | `GET /monitors`, `POST /monitors`, `PUT /monitors/{id}`, `DELETE /monitors/{id}`, `POST /monitors/{id}/check` |
| Notifications | `GET /notifications`, `POST /notifications/read`, `DELETE /notifications/{id}` |
| Dashboard / Settings | `GET /dashboard`, `GET /settings/status`, `PUT /settings/profile`, `POST /settings/test-gemini`, `POST /settings/test-database` |
| Health | `GET /api/health` |

All routes except register/login/demo/health require `Authorization: Bearer <token>`. Full request/response examples are in [docs/API.md](docs/API.md).

---

## Tests

```powershell
cd backend
.\venv\Scripts\python.exe -m pytest tests -q
```

Current result on this machine: **22 passed**. The suite uses a throwaway SQLite database and covers:

- health, demo login, auth guard and cross-user isolation;
- notes, deadlines, monitors, settings and dashboard endpoints;
- PDF upload -> PyMuPDF extraction -> extractive analysis -> citation -> PDF download;
- report generation -> PDF (`%PDF`) and DOCX (`PK`) downloads;
- research project creation, agent task tracking and deletion.

Frontend production build:

```powershell
cd frontend
npm run build
```

See [docs/SETUP_AND_TESTING.md](docs/SETUP_AND_TESTING.md) for troubleshooting and a manual end-to-end checklist.

---

## Project structure

```text
ResearchPilot AI/
├── backend/
│   ├── app/
│   │   ├── agents/            # orchestrator, planner, discovery, analyzer, comparison, gap, report
│   │   ├── api/               # FastAPI routers
│   │   ├── automation/        # APScheduler jobs: monitors, deadline reminders
│   │   ├── database/          # SQLAlchemy models, engine, seed
│   │   ├── prompts/           # Gemini prompt builders
│   │   ├── services/          # AI, academic APIs, PDF, citations, report rendering
│   │   ├── utils/             # security, serializers, validators, text cleaning
│   │   ├── config.py
│   │   ├── main.py
│   │   └── schemas.py
│   ├── tests/
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   └── index.css
│   ├── package.json
│   └── .env.example
├── docs/
│   ├── ARCHITECTURE.md
│   ├── API.md
│   └── SETUP_AND_TESTING.md
├── supabase/schema.sql
├── storage/                    # SQLite DB, uploaded PDFs, generated reports
├── docker-compose.yml
└── README.md
```

---

## Limitations and honest notes

- **Not a systematic review.** Retrieval is limited to three public APIs and the configured year range. It does not replace a registered protocol, exhaustive database search, or expert screening.
- **Open-access coverage varies.** Only a small number of PDFs are downloaded per run; other papers are analyzed from abstracts and labeled `abstract`.
- **Gemini can be wrong.** AI-assisted fields and synthesis are labeled; every claim must be checked against the cited paper.
- **Gaps are suggestions.** They are generated only from cited author-reported limitations/future scope and are never presented as confirmed novelty.
- **Scheduler is process-local.** Deadline reminders and publication monitors run only while the FastAPI backend is running.
- **Local auth is demo-grade.** PBKDF2 + JWT with user isolation is implemented, but production deployments should add email verification, password reset, rate limiting, HTTPS and a managed secret.
- **LangGraph executes in the verified run.** The orchestrator compiles a real `langgraph.graph.StateGraph` and the live end-to-end run logged `LangGraph research workflow compiled successfully`. A sequential fallback with identical nodes remains available for environments where LangGraph cannot import or compile; it is not a simulation of agent output.
- **Docker files are optional and were not executed on this machine** because Docker is not installed locally. The documented local workflow is the verified path.

---

## Security

- No API keys in source, frontend bundle, or logs.
- `.env.example` contains placeholders only.
- Service-role keys remain server-side.
- JWT secret must be changed before any shared deployment.
- All user-owned rows are filtered by `user_id`; Supabase RLS policies are in `supabase/schema.sql`.
- Uploaded files are validated by extension, content signature, size and text-layer presence; stored filenames are sanitized.
- Report/PDF downloads require an authenticated request and are restricted to the configured storage directories.

---

## License

Built as a hackathon project. Add your preferred license before redistribution.
