-- 授業の予定を 1 つの表（class_events）にまとめる
--
-- これまでは、日付を指定した授業の予定が 3 つの表に分かれていた。
--   - class_exceptions : LMS の授業の休講・変更・補講
--   - extra_classes    : 臨時授業（LMS にない授業）
--   - school_breaks    : 休み（長期休み・休校日）
-- 別々の表だと、管理画面などが互いの登録を知らず（例: 休みの中の補講）、種類を足すたびに表・読み出し・画面が増える。
-- 1 つの表にまとめ、種類（kind）で分ける。
--   kind = 'break'  : 休み。name（休みの名前）と期間（start_date〜end_date）。いつもの授業を出さない
--   kind = 'cancel' : 休講。course_id の periods の時限（空ならその日の全時限）
--   kind = 'change' : 変更。course_id のその日の時限（空ならいつもの時限）・時限ごとの時刻と教室
--   kind = 'extra'  : 補講・振替。periods の時限に足す。course_id が空なら臨時授業（LMS にない授業。name が授業名）
--   course_code     : 対象のコース（IA・IS など）。空なら全コース共通
--   start_date / end_date : 期間（両端を含む）。休み以外は 1 日（同じ日）
--
-- 読み出し（get_class_exceptions・get_school_breaks）は、名前と返す形をそのままにして、この表から読む。
-- 前の 3 つの表は、すぐには消さずに名前を変えて残す（old_ を付ける。問題がないと分かってから消す）。
-- 名前を変えるので、切り替えの前に開いていた管理画面から前の表に書こうとしても、エラーになる（気づかずに前の表に入ることはない）。

create table if not exists public.class_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('break', 'cancel', 'change', 'extra')),
  course_id integer,
  name text check (char_length(name) <= 100),
  course_code text,
  start_date date not null,
  end_date date not null,
  periods integer[],
  period_times jsonb,
  classroom text check (char_length(classroom) <= 50),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint class_events_date_order check (start_date <= end_date),
  -- 休み以外は 1 日
  constraint class_events_one_day check (kind = 'break' or start_date = end_date),
  -- 休みは名前と期間だけ（授業・時限は持たない）
  constraint class_events_break_shape check (
    kind <> 'break' or (course_id is null and periods is null and name is not null and char_length(name) between 1 and 50)),
  -- 休講・変更は LMS の授業に付ける
  constraint class_events_course check (kind not in ('cancel', 'change') or course_id is not null),
  -- 補講は時限が要る。臨時授業（授業なし）は名前が要る
  constraint class_events_extra_periods check (kind <> 'extra' or (periods is not null and cardinality(periods) > 0)),
  constraint class_events_temp_named check (kind <> 'extra' or course_id is not null or (name is not null and char_length(name) >= 1))
);

create index if not exists class_events_dates on public.class_events (start_date, end_date);

-- LMS の授業の予定は、1 つの授業・1 日・1 対象につき 1 件（これまでの class_exceptions と同じ）
create unique index if not exists class_events_one_per_day
  on public.class_events (course_id, coalesce(course_code, ''), start_date)
  where course_id is not null;

alter table public.class_events enable row level security;

-- 読むのはログイン中の全員（自分に関係するものは読み出しの関数で絞る）。書くのは管理者（管理者・開発者）だけ
drop policy if exists "class_events readable by signed-in users" on public.class_events;
create policy "class_events readable by signed-in users"
  on public.class_events for select
  to authenticated
  using (true);

drop policy if exists "class_events writable by admins" on public.class_events;
create policy "class_events writable by admins"
  on public.class_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.class_events to authenticated;

-- これまでの登録を移す（登録した順）
insert into public.class_events (kind, course_id, name, course_code, start_date, end_date, periods, period_times, classroom, note, created_at, created_by)
select kind, course_id, name, course_code, start_date, end_date, periods, period_times, classroom, note, created_at, created_by
from (
  select e.kind, e.course_id, null::text as name, e.course_code, e.date as start_date, e.date as end_date,
         e.periods, e.period_times, e.classroom, e.note, e.created_at, e.created_by
  from public.class_exceptions e
  union all
  select 'extra', null, x.name, x.course_code, x.date, x.date,
         x.periods, x.period_times, x.classroom, x.note, x.created_at, x.created_by
  from public.extra_classes x
  union all
  select 'break', null, b.name, b.course_code, b.start_date, b.end_date,
         null, null, null, b.note, b.created_at, b.created_by
  from public.school_breaks b
) moved
order by created_at;

-- その人に関係する授業の予定のうち、休み以外（休講・変更・補講・臨時授業）。返す形はこれまでと同じ
--   - LMS の授業: 自分が取っている授業で、対象が全コース共通か自分のコース。
--                 同じ授業・同じ日に「全コース共通」と「自分のコース向け」があれば、自分のコース向け
--   - 臨時授業  : 補講と同じ形（kind = 'extra'）で、course_id は負の数（-id）
create or replace function public.get_class_exceptions(p_user_id uuid, p_from date, p_to date)
returns table (
  id bigint,
  course_id integer,
  name text,
  date date,
  kind text,
  periods integer[],
  period_times jsonb,
  classroom text,
  note text,
  attendance_id integer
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
  (
    select distinct on (e.course_id, e.start_date)
      e.id,
      e.course_id,
      c.name::text,
      e.start_date,
      e.kind::text,
      e.periods,
      e.period_times,
      nullif(e.classroom, '')::text,
      nullif(e.note, '')::text,
      c.attendance_id
    from public.class_events e
    join public.user_lms_courses c on c.user_id = p_user_id and c.course_id = e.course_id
    where e.kind <> 'break'
      and e.start_date between p_from and p_to
      and (e.course_code is null or e.course_code = v_course_code)
    order by e.course_id, e.start_date, (e.course_code is null), e.id
  )
  union all
  select
    x.id,
    (-x.id)::integer,
    x.name::text,
    x.start_date,
    'extra'::text,
    x.periods,
    x.period_times,
    nullif(x.classroom, '')::text,
    nullif(x.note, '')::text,
    null::integer
  from public.class_events x
  where x.kind = 'extra' and x.course_id is null
    and x.start_date between p_from and p_to
    and (x.course_code is null or x.course_code = v_course_code);
end;
$$;

revoke all on function public.get_class_exceptions(uuid, date, date) from public, anon;
grant execute on function public.get_class_exceptions(uuid, date, date) to authenticated, service_role;

-- その人に関係する休み（対象が全コース共通か自分のコースで、期間が p_from〜p_to に重なるもの）。返す形はこれまでと同じ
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
  from public.class_events b
  where b.kind = 'break'
    and b.start_date <= p_to and b.end_date >= p_from
    and (b.course_code is null or b.course_code = v_course_code)
  order by b.start_date, b.id;
end;
$$;

revoke all on function public.get_school_breaks(uuid, date, date) from public, anon;
grant execute on function public.get_school_breaks(uuid, date, date) to authenticated, service_role;

-- 前の表は名前を変えて残す（問題がないと分かってから消す）
alter table public.class_exceptions rename to old_class_exceptions;
alter table public.extra_classes rename to old_extra_classes;
alter table public.school_breaks rename to old_school_breaks;
