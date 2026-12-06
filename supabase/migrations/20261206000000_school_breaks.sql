-- 休み（長期休み・休校日）
--
-- 夏休み・冬休み・春休みや、大学祭・入試などで授業のない日を、管理者が期間で登録する。
-- その期間は、いつもの時間割の授業を出さない（時間割の画面・授業前の通知・カレンダー連携）。
-- 休みの間でも、日付を指定して登録した補講・臨時授業・時限を指定した授業の変更（class_exceptions など）は出す。
--   name        : 休みの名前（例: 冬休み）
--   start_date / end_date : 期間（両端を含む。1 日だけなら同じ日）
--   course_code : 対象のコース（IA・IS など）。空なら全コース共通

create table if not exists public.school_breaks (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 50),
  course_code text,
  start_date date not null,
  end_date date not null,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint school_breaks_date_order check (start_date <= end_date)
);

create index if not exists school_breaks_dates on public.school_breaks (start_date, end_date);

alter table public.school_breaks enable row level security;

-- 読むのはログイン中の全員（自分に関係するものは get_school_breaks で絞る）。書くのは管理者だけ
drop policy if exists "school_breaks readable by signed-in users" on public.school_breaks;
create policy "school_breaks readable by signed-in users"
  on public.school_breaks for select
  to authenticated
  using (true);

drop policy if exists "school_breaks writable by admins" on public.school_breaks;
create policy "school_breaks writable by admins"
  on public.school_breaks for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.school_breaks to authenticated;

-- その人に関係する休み（対象が全コース共通か自分のコースで、期間が p_from〜p_to に重なるもの）
create or replace function public.get_school_breaks(p_user_id uuid, p_from date, p_to date)
returns table (
  id bigint,
  name text,
  start_date date,
  end_date date,
  note text
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_course_code text;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'forbidden';
  end if;

  select p.course_code into v_course_code from public.profiles p where p.user_id = p_user_id;

  return query
  select b.id, b.name::text, b.start_date, b.end_date, nullif(b.note, '')::text
  from public.school_breaks b
  where b.start_date <= p_to and b.end_date >= p_from
    and (b.course_code is null or b.course_code = v_course_code)
  order by b.start_date, b.id;
end;
$$;

revoke all on function public.get_school_breaks(uuid, date, date) from public, anon;
grant execute on function public.get_school_breaks(uuid, date, date) to authenticated, service_role;
