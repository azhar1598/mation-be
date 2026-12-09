-- Hide scorecards from trending without deleting analysis.
-- Run in Supabase SQL editor (service role migrations).

alter table podverdict_episode_analyses
  add column if not exists archived_at timestamptz default null;

create index if not exists podverdict_episode_archived_idx
  on podverdict_episode_analyses (archived_at nulls first, created_at desc);