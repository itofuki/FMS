-- 長期休みなどで使われない時期に、Supabase（無料プラン）が一時停止しないようにする。
-- Vercel の Cron が毎日 1 回 keep_alive() を呼び、DB にアクセスする（api/keep-alive.ts）。
-- 最後に呼ばれた時刻を残して、毎日動いているかを確かめられるようにする。

create table if not exists public.keep_alive (
  id smallint primary key default 1 check (id = 1),  -- 1 行だけ
  last_at timestamptz not null default now()
);
alter table public.keep_alive enable row level security;
-- 読み書きは下の関数からだけ（決まりを作らないので、画面からは読めない・書けない）

/** 最後にアクセスした時刻を今にして、その時刻を返す */
create or replace function public.keep_alive()
returns timestamptz
language sql
security definer
set search_path = public
as $$
  insert into public.keep_alive (id, last_at) values (1, now())
  on conflict (id) do update set last_at = excluded.last_at
  returning last_at;
$$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
