-- Meta + scheduler for direct social posting (run in Supabase SQL editor).

create table if not exists podverdict_meta_connection (
  id text primary key default 'default',
  page_id text not null,
  page_name text not null default '',
  page_access_token text not null,
  ig_user_id text,
  ig_username text,
  threads_user_id text,
  user_access_token text,
  token_expires_at timestamptz,
  connected_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null
);

create table if not exists podverdict_linkedin_connection (
  id text primary key default 'default',
  member_id text,
  member_name text,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz,
  connected_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null
);

create table if not exists podverdict_scheduled_posts (
  id uuid default gen_random_uuid() primary key,
  episode_slug text not null,
  episode_title text not null,
  platforms text[] not null
    check (array_length(platforms, 1) >= 1),
  scheduled_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'published', 'failed', 'cancelled')),
  last_error text,
  attempts integer not null default 0 check (attempts >= 0),
  published_at timestamptz,
  created_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null
);

create index if not exists podverdict_scheduled_posts_due_idx
  on podverdict_scheduled_posts (status, scheduled_at)
  where status = 'pending';

alter table podverdict_meta_connection enable row level security;
alter table podverdict_linkedin_connection enable row level security;
alter table podverdict_scheduled_posts enable row level security;