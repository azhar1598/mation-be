-- Private Meta connection for Nor.Quran.313. Run in Supabase before connecting.
create table if not exists public.nor_quran_meta_connection (
  id text primary key check (id = 'default'),
  page_id text not null,
  page_name text not null,
  page_access_token text not null,
  ig_user_id text not null,
  ig_username text not null,
  connected_at timestamptz not null default now()
);

alter table public.nor_quran_meta_connection enable row level security;
revoke all on table public.nor_quran_meta_connection from public, anon, authenticated;
grant select, insert, update, delete on table public.nor_quran_meta_connection to service_role;
