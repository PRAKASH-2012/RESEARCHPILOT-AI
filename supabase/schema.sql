-- ============================================================================
-- ResearchPilot AI - Supabase / PostgreSQL schema with Row Level Security
-- ============================================================================
-- Run this file in the Supabase SQL editor when you want a managed database.
-- The backend can also create these tables automatically through SQLAlchemy;
-- this file is the canonical reference and adds RLS policies.
--
-- Security model
-- --------------
-- The FastAPI backend connects with DATABASE_URL and scopes every query by
-- user_id. When the backend uses the Supabase service-role connection, RLS is
-- bypassed by PostgreSQL (service_role BYPASSRLS), so the application-level
-- user_id filter remains the primary control.
--
-- The policies below protect direct Supabase client access. They accept either:
--   * auth.uid()::text  - when users.id is the Supabase Auth user UUID, or
--   * current_setting('app.current_user_id', true) - when a trusted backend
--     sets the session variable before querying.
--
-- Never expose SUPABASE_SERVICE_ROLE_KEY to a browser or commit it to git.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------
create table if not exists public.users (
    id                  varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    email               varchar(255) not null unique,
    password_hash       varchar(255) not null,
    full_name           varchar(120) not null default 'Researcher',
    citation_format     varchar(10) not null default 'APA',
    notification_prefs  jsonb not null default '{"in_app": true, "deadlines": true, "new_papers": true}'::jsonb,
    is_active           boolean not null default true,
    created_at          timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.research_projects (
    id              varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id         varchar(32) not null references public.users(id) on delete cascade,
    title           varchar(300) not null,
    topic           varchar(500) not null,
    domain          varchar(120) not null default 'General',
    keywords        jsonb not null default '[]'::jsonb,
    year_from       integer not null default 2020,
    year_to         integer not null default 2026,
    target_papers   integer not null default 10,
    objective       text not null default '',
    citation_format varchar(10) not null default 'APA',
    status          varchar(30) not null default 'queued',
    progress        integer not null default 0,
    plan            jsonb not null default '{}'::jsonb,
    comparison      jsonb not null default '{}'::jsonb,
    sources_status  jsonb not null default '{}'::jsonb,
    errors          jsonb not null default '[]'::jsonb,
    error           text,
    created_at      timestamp not null default (now() at time zone 'utc'),
    updated_at      timestamp not null default (now() at time zone 'utc')
);
create index if not exists ix_projects_user_created on public.research_projects(user_id, created_at);

create table if not exists public.papers (
    id              varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id         varchar(32) not null references public.users(id) on delete cascade,
    project_id      varchar(32) references public.research_projects(id) on delete cascade,
    monitor_id      varchar(32),
    fingerprint     varchar(64) not null,
    title           varchar(1000) not null,
    authors         jsonb not null default '[]'::jsonb,
    abstract        text not null default '',
    year            integer,
    source          varchar(50) not null default 'unknown',
    external_id     varchar(255),
    doi             varchar(255),
    url             text,
    pdf_url         text,
    pdf_path        text,
    venue           varchar(500),
    citation_count  integer not null default 0,
    relevance_score double precision not null default 0,
    is_saved        boolean not null default false,
    is_analyzed     boolean not null default false,
    created_at      timestamp not null default (now() at time zone 'utc'),
    constraint uq_paper_project_fingerprint unique (user_id, project_id, fingerprint)
);
create index if not exists ix_papers_user_created on public.papers(user_id, created_at);
create index if not exists ix_papers_project on public.papers(project_id);

create table if not exists public.paper_analysis (
    id                  varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id             varchar(32) not null references public.users(id) on delete cascade,
    paper_id            varchar(32) not null unique references public.papers(id) on delete cascade,
    objective           text not null default 'Not stated in the available text.',
    problem_statement   text not null default 'Not stated in the available text.',
    methodology         text not null default 'Not stated in the available text.',
    technologies        jsonb not null default '[]'::jsonb,
    dataset             text not null default 'Not stated in the available text.',
    results             text not null default 'Not stated in the available text.',
    limitations         jsonb not null default '[]'::jsonb,
    future_scope        text not null default 'Not stated in the available text.',
    summary             text not null default '',
    key_contributions   jsonb not null default '[]'::jsonb,
    evidence_scope      varchar(20) not null default 'abstract',
    analysis_method     varchar(20) not null default 'extractive',
    model               varchar(80),
    chunks_used         integer not null default 0,
    created_at          timestamp not null default (now() at time zone 'utc'),
    updated_at          timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.research_notes (
    id          varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id     varchar(32) not null references public.users(id) on delete cascade,
    project_id  varchar(32) references public.research_projects(id) on delete cascade,
    paper_id    varchar(32) references public.papers(id) on delete cascade,
    title       varchar(300) not null,
    content     text not null,
    tags        jsonb not null default '[]'::jsonb,
    created_at  timestamp not null default (now() at time zone 'utc'),
    updated_at  timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.citations (
    id          varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id     varchar(32) not null references public.users(id) on delete cascade,
    paper_id    varchar(32) not null references public.papers(id) on delete cascade,
    project_id  varchar(32),
    format      varchar(10) not null default 'APA',
    text        text not null,
    created_at  timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.research_gaps (
    id                      varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id                 varchar(32) not null references public.users(id) on delete cascade,
    project_id              varchar(32) not null references public.research_projects(id) on delete cascade,
    title                   varchar(400) not null,
    description             text not null,
    evidence                jsonb not null default '[]'::jsonb,
    supporting_limitations  jsonb not null default '[]'::jsonb,
    suggested_direction     text not null default '',
    confidence              varchar(20) not null default 'suggested',
    created_at              timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.agent_tasks (
    id          varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id     varchar(32) not null references public.users(id) on delete cascade,
    project_id  varchar(32) not null references public.research_projects(id) on delete cascade,
    agent_name  varchar(80) not null,
    status      varchar(20) not null default 'queued',
    progress    integer not null default 0,
    message     text not null default '',
    output      jsonb not null default '{}'::jsonb,
    error       text,
    sequence    integer not null default 0,
    started_at  timestamp,
    finished_at timestamp
);
create index if not exists ix_tasks_project_sequence on public.agent_tasks(project_id, sequence);

create table if not exists public.deadlines (
    id               varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id          varchar(32) not null references public.users(id) on delete cascade,
    project_id       varchar(32),
    title            varchar(300) not null,
    description      text not null default '',
    due_at           timestamp not null,
    reminder_minutes integer not null default 1440,
    status           varchar(20) not null default 'active',
    notified_at      timestamp,
    created_at       timestamp not null default (now() at time zone 'utc')
);
create index if not exists ix_deadlines_due_at on public.deadlines(due_at);

create table if not exists public.notifications (
    id          varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id     varchar(32) not null references public.users(id) on delete cascade,
    type        varchar(30) not null default 'info',
    title       varchar(300) not null,
    message     text not null default '',
    link        varchar(500),
    is_read     boolean not null default false,
    created_at  timestamp not null default (now() at time zone 'utc')
);
create index if not exists ix_notifications_user_read on public.notifications(user_id, is_read, created_at);

create table if not exists public.research_monitors (
    id               varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id          varchar(32) not null references public.users(id) on delete cascade,
    topic            varchar(400) not null,
    keywords         jsonb not null default '[]'::jsonb,
    domain           varchar(120) not null default 'General',
    year_from        integer not null default 2024,
    year_to          integer not null default 2026,
    active           boolean not null default true,
    interval_minutes integer not null default 60,
    last_checked_at  timestamp,
    last_seen        jsonb not null default '[]'::jsonb,
    created_at       timestamp not null default (now() at time zone 'utc')
);

create table if not exists public.reports (
    id               varchar(32) primary key default replace(gen_random_uuid()::text, '-', ''),
    user_id          varchar(32) not null references public.users(id) on delete cascade,
    project_id       varchar(32) not null references public.research_projects(id) on delete cascade,
    title            varchar(400) not null,
    summary          text not null default '',
    content_markdown text not null default '',
    pdf_path         text,
    docx_path        text,
    citations_count  integer not null default 0,
    created_at       timestamp not null default (now() at time zone 'utc')
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.research_projects enable row level security;
alter table public.papers enable row level security;
alter table public.paper_analysis enable row level security;
alter table public.research_notes enable row level security;
alter table public.citations enable row level security;
alter table public.research_gaps enable row level security;
alter table public.agent_tasks enable row level security;
alter table public.deadlines enable row level security;
alter table public.notifications enable row level security;
alter table public.research_monitors enable row level security;
alter table public.reports enable row level security;

-- Users may read/update only their own profile row.
drop policy if exists users_self_select on public.users;
create policy users_self_select on public.users
    for select using (id = auth.uid()::text or id = current_setting('app.current_user_id', true));

drop policy if exists users_self_update on public.users;
create policy users_self_update on public.users
    for update using (id = auth.uid()::text or id = current_setting('app.current_user_id', true))
    with check (id = auth.uid()::text or id = current_setting('app.current_user_id', true));

-- Every other table has a user_id owner column. The DO block keeps the
-- policies consistent and easy to audit.
do $$
declare
    table_name text;
    owner_expression text := 'user_id = auth.uid()::text or user_id = current_setting(''app.current_user_id'', true)';
begin
    foreach table_name in array array[
        'research_projects', 'papers', 'paper_analysis', 'research_notes',
        'citations', 'research_gaps', 'agent_tasks', 'deadlines',
        'notifications', 'research_monitors', 'reports'
    ]
    loop
        execute format('drop policy if exists owner_select on public.%I', table_name);
        execute format('create policy owner_select on public.%I for select using (%s)', table_name, owner_expression);

        execute format('drop policy if exists owner_insert on public.%I', table_name);
        execute format('create policy owner_insert on public.%I for insert with check (%s)', table_name, owner_expression);

        execute format('drop policy if exists owner_update on public.%I', table_name);
        execute format('create policy owner_update on public.%I for update using (%s) with check (%s)', table_name, owner_expression, owner_expression);

        execute format('drop policy if exists owner_delete on public.%I', table_name);
        execute format('create policy owner_delete on public.%I for delete using (%s)', table_name, owner_expression);
    end loop;
end
$$;

-- Optional pgvector support for future semantic re-ranking. The current
-- release performs retrieval through arXiv, Semantic Scholar and Crossref and
-- does not require pgvector; enable this block only if you add embeddings.
-- create extension if not exists vector;
-- create table if not exists public.paper_embeddings (
--     id varchar(32) primary key,
--     user_id varchar(32) not null references public.users(id) on delete cascade,
--     paper_id varchar(32) not null references public.papers(id) on delete cascade,
--     chunk_index integer not null,
--     content text not null,
--     embedding vector(768) not null,
--     created_at timestamp not null default (now() at time zone 'utc')
-- );
-- alter table public.paper_embeddings enable row level security;
-- create policy owner_all on public.paper_embeddings
--     using (user_id = auth.uid()::text or user_id = current_setting('app.current_user_id', true))
--     with check (user_id = auth.uid()::text or user_id = current_setting('app.current_user_id', true));
