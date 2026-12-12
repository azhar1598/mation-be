-- Nor.Quran.313 automation schedule + run history. Run in Supabase SQL editor.

create table if not exists public.nor_quran_automation (
  id text primary key check (id = 'default'),
  enabled boolean not null default true,
  times text[] not null default array['07:00', '12:00', '17:00', '21:00']::text[],
  days integer[] not null default array[0, 1, 2, 3, 4, 5, 6]::integer[],
  audio_id text not null default '632269391951772',
  audio_label text not null default 'The Pearly Gates · Brent Bourgeois',
  completed_slots text[] not null default array[]::text[],
  history jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

insert into public.nor_quran_automation (id)
values ('default')
on conflict (id) do nothing;

alter table public.nor_quran_automation enable row level security;
revoke all on table public.nor_quran_automation from public, anon, authenticated;
grant select, insert, update, delete on table public.nor_quran_automation to service_role;
