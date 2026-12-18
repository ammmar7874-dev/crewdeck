-- CrewDeck — PostgreSQL schema (Neon / Supabase free tier ready)
-- Demo mode runs entirely in the browser; this schema is the production home
-- for rosters, boards and run history.

create table if not exists agents (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  role        text not null,
  goal        text not null,
  backstory   text not null default '',
  tools       text[] not null default '{}',
  model       text not null default 'llama-3.3-70b',
  temperature numeric(2,1) not null default 0.5 check (temperature between 0 and 1),
  city        text not null default 'Remote',
  badge       text not null,
  photo_url   text,
  created_at  timestamptz not null default now()
);

create table if not exists tasks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text not null default '',
  agent_id    uuid references agents(id) on delete set null,
  expected    text not null default '',
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists task_dependencies (
  task_id       uuid not null references tasks(id) on delete cascade,
  depends_on_id uuid not null references tasks(id) on delete cascade,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);

create table if not exists runs (
  id           uuid primary key default gen_random_uuid(),
  brief        text not null,
  status       text not null check (status in ('completed','cancelled','failed')),
  mode         text not null default 'demo',  -- demo | groq | gemini | openai | anthropic
  started_at   timestamptz not null default now(),
  duration_ms  int not null default 0,
  deliverable  text not null default ''
);

create table if not exists run_steps (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references runs(id) on delete cascade,
  task_id     uuid references tasks(id) on delete set null,
  agent_name  text not null,
  agent_role  text not null,
  output      text not null,
  tool        text not null default '',
  tool_detail text not null default '',
  ms          int not null default 0,
  tokens      int not null default 0,
  mode        text not null default 'demo',
  step_order  int not null default 0
);

create index if not exists idx_runs_started on runs (started_at desc);
create index if not exists idx_steps_run on run_steps (run_id, step_order);

insert into agents (name, role, goal, city, badge, tools, model, temperature) values
  ('Sana Qureshi',    'Market Researcher', 'Find what buyers actually pay for.',              'Karachi, PK',    'CD-0147', '{Web Search,File Read}', 'llama-3.3-70b',    0.4),
  ('Tomas Lindqvist', 'Fact-Checker',      'Kill every number without a second source.',     'Gothenburg, SE', 'CD-0083', '{Web Search,Calculator}','llama-3.3-70b',    0.1),
  ('Priya Raghavan',  'Copywriter',        'Sentences a tired human finishes reading.',      'Kochi, IN',      'CD-0219', '{File Read}',            'gemini-2.0-flash', 0.8),
  ('Diego Fuentes',   'Data Analyst',      'Boring, correct, unarguable arithmetic.',        'Valparaíso, CL', 'CD-0061', '{Calculator,File Read}', 'llama-3.1-8b',     0.2),
  ('Amara Okafor',    'Strategy Lead',     'Decide what we are NOT doing, then defend it.',  'Lagos, NG',      'CD-0007', '{Web Search,Calculator}','claude-sonnet',    0.5),
  ('Felix Braun',     'Editor',            'Cut 30% of the words, keep 100% of meaning.',    'Leipzig, DE',    'CD-0112', '{File Read}',            'gpt-4o-mini',      0.3),
  ('Yuki Tanaka',     'SEO Scout',         'Find phrases strangers type at 1 a.m.',          'Kyoto, JP',      'CD-0176', '{Web Search}',           'gemini-2.0-flash', 0.6)
on conflict do nothing;
