-- Run after podverdict_migration.sql (Supabase SQL editor or psql).

create table if not exists podverdict_social_posts (
  id uuid default gen_random_uuid() primary key,
  episode_slug text not null,
  episode_title text not null,
  platforms text[] not null
    check (array_length(platforms, 1) >= 1),
  provider text not null
  check (provider in ('ayrshare', 'webhook', 'none')),
  status text not null
    check (status in ('success', 'failed')),
  message text not null default '',
  share_url text not null default '',
  provider_response jsonb,
  created_at timestamptz default timezone('utc'::text, now()) not null
);

create index if not exists podverdict_social_posts_created_idx
  on podverdict_social_posts (created_at desc);

create index if not exists podverdict_social_posts_slug_idx
  on podverdict_social_posts (episode_slug, created_at desc);

alter table podverdict_social_posts enable row level security;