-- PROPOSAL ONLY. Apply mat karo jab tak owner na kahe.
-- Target: Jarvis ka maujooda Supabase project (Preview aur Production ek hi DB).
-- Sirf nayi habit_* tables banata hai; Jarvis ki maujooda kisi table ko nahi chhuta.
-- Koi naam pehle se ho to poora transaction fail hota hai (jaan boojhkar "if not exists" nahi).

begin;

create function public.habit_sync_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- purana update naye data ko na dhake
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.server_updated_at := pg_catalog.clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'habit_habits',          -- IndexedDB habits
    'habit_logs',            -- habit_logs
    'habit_sleep_logs',      -- sleep_logs
    'habit_mood_logs',       -- mood_logs
    'habit_reflections',     -- reflections
    'habit_edit_passes',     -- edit_passes
    'habit_streak_freezes',  -- streak_freezes
    'habit_prefs'            -- settings aur sync hone wali localStorage keys
  ] loop
    execute format($f$
      create table public.%1$I (
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        key text not null,
        data jsonb not null default '{}'::jsonb,
        updated_at timestamptz not null,
        deleted boolean not null default false,
        server_updated_at timestamptz not null default now(),
        primary key (user_id, key)
      )$f$, t);
    execute format('create index on public.%I (user_id, server_updated_at)', t);
    execute format('create trigger habit_touch before insert or update on public.%I for each row execute function public.habit_sync_touch()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($f$
      create policy habit_own_rows on public.%I for all to authenticated
      using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
      with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
    $f$, t);
  end loop;
end $$;

-- token / login jaisi cheezein kabhi cloud me na jayen
alter table public.habit_prefs add constraint habit_prefs_no_secrets
  check (key not in ('turso_token', 'turso_url', 'turso_verified', 'dailyos:token', 'dailyos:authed'));

commit;
