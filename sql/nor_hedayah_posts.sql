-- Nor Hedayah (Quran IG / Threads) — posted ayah ledger. Run in Supabase SQL editor.

create table if not exists nor_hedayah_posts (
  id uuid default gen_random_uuid() primary key,
  surah_number integer not null check (surah_number between 1 and 114),
  ayah_number integer not null check (ayah_number >= 1),
  reference_label text not null,
  reference_key text not null,
  arabic_text text not null,
  translation_text text not null,
  reflection_line text not null default '',
  posted_at timestamptz not null default timezone('utc'::text, now()),
  platforms text[] not null default array['instagram', 'threads']::text[],
  status text not null default 'posted'
    check (status in ('draft', 'posted', 'scheduled')),
  notes text not null default '',
  created_at timestamptz not null default timezone('utc'::text, now()),
  constraint nor_hedayah_posts_reference_key_unique unique (reference_key),
  constraint nor_hedayah_posts_surah_ayah_unique unique (surah_number, ayah_number)
);

create index if not exists nor_hedayah_posts_posted_at_idx
  on nor_hedayah_posts (posted_at desc);

alter table public.nor_hedayah_posts enable row level security;
revoke all on table public.nor_hedayah_posts from public, anon, authenticated;
grant select, insert, update, delete on table public.nor_hedayah_posts to service_role;