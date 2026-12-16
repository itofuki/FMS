-- 出席の受付の時刻を、授業ごとに調整できるようにする（#84）
--
-- 授業によって、出席を受け付ける時刻が授業の開始時刻と同じとは限らない。
-- 基本は「開始 5 分前〜開始 5 分後」のまま、管理者が授業の既定値で変えられるようにする。
--   - lms_course_defaults.attend_open / attend_close : 受付の始まり・終わり（授業の開始から何分。前はマイナス）。
--     null なら既定（-5・+5。_shared/reminders.ts の ATTEND_OPEN_DEFAULT / ATTEND_CLOSE_DEFAULT）
--   - get_effective_timetable : その値を返す（返す列が増えるので、作り直す。ほかは 20261125000000 と同じ）
-- 授業前の通知は受付の始まりに送り、パスワードの入力バー・「自動で開く」も同じ時刻に合わせる。

alter table public.lms_course_defaults
  add column if not exists attend_open smallint check (attend_open between -60 and 120),
  add column if not exists attend_close smallint check (attend_close between -60 and 120);

alter table public.lms_course_defaults drop constraint if exists lms_course_defaults_attend_order;
alter table public.lms_course_defaults
  add constraint lms_course_defaults_attend_order
  check (attend_open is null or attend_close is null or attend_open < attend_close);

drop function if exists public.get_effective_timetable(uuid);

create function public.get_effective_timetable(p_user_id uuid)
returns table (
  id integer,
  name text,
  teacher text,
  wday text,
  period integer,
  classroom text,
  category_code text,
  attendance_id integer,
  start_time text,
  end_time text,
  attend_open integer,
  attend_close integer
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_course_code text;
begin
  -- ログイン中のユーザーは自分の分だけ（service_role は auth.uid() が null なので誰の分でも読める）
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'forbidden';
  end if;

  select p.course_code into v_course_code from public.profiles p where p.user_id = p_user_id;

  return query
  with merged as (
    select
      c.course_id,
      c.name,
      c.teachers,
      coalesce(nullif(dc.teacher, ''), nullif(da.teacher, '')) as m_teacher,
      c.attendance_id,
      -- 曜日・時限: 管理者の既定値（コース別 > 全コース共通）> LMS のコース名から読み取った値 > 本人が入れた値
      coalesce(dc.wday, da.wday, c.wday, s.wday) as m_wday,
      coalesce(dc.periods, da.periods, c.periods, s.periods) as m_periods,
      -- 教室: 管理者の既定値だけ（本人が入れた教室は使わない）
      coalesce(nullif(dc.classroom, ''), nullif(da.classroom, '')) as m_classroom,
      -- 時限ごとの時刻・教室は管理者の既定値だけ（コース別 > 全コース共通）
      coalesce(dc.period_times, da.period_times) as m_times,
      coalesce(dc.start_time, da.start_time) as m_start,
      coalesce(dc.end_time, da.end_time) as m_end,
      -- 出席の受付（開始から何分）: コース別 > 全コース共通。null なら既定（-5 分〜+5 分。画面・通知の側で決める）
      coalesce(dc.attend_open, da.attend_open) as m_attend_open,
      coalesce(dc.attend_close, da.attend_close) as m_attend_close
    from public.user_lms_courses c
    left join public.user_course_settings s on s.user_id = c.user_id and s.course_id = c.course_id
    left join public.lms_course_defaults dc on dc.course_id = c.course_id and dc.course_code = v_course_code
    left join public.lms_course_defaults da on da.course_id = c.course_id and da.course_code is null
    where c.user_id = p_user_id
      and not coalesce(s.hidden, false)
      -- 管理者が「授業ではない」とした名目上のコース（お知らせ用など）は出さない
      and not coalesce(dc.not_a_class, da.not_a_class, false)
  )
  select
    m.course_id::integer,
    m.name::text,
    coalesce(m.m_teacher, case
      when cardinality(m.teachers) = 0 then ''
      when cardinality(m.teachers) <= 3 then array_to_string(m.teachers, '・')
      else array_to_string(m.teachers[1:2], '・') || ' ほか'
    end)::text,
    m.m_wday::text,
    p.period::integer,
    -- 時限ごとの教室 > コース全体の教室
    coalesce(nullif(trim(m.m_times -> p.period::text ->> 'room'), ''), m.m_classroom)::text,
    null::text,
    m.attendance_id::integer,
    -- 時限ごとの時刻 > 以前の形（最初の時限の開始・最後の時限の終了）
    coalesce(
      nullif(m.m_times -> p.period::text ->> 'start', ''),
      case when p.period = (select min(x) from unnest(m.m_periods) as x) then to_char(m.m_start, 'HH24:MI') end
    )::text,
    coalesce(
      nullif(m.m_times -> p.period::text ->> 'end', ''),
      case when p.period = (select max(x) from unnest(m.m_periods) as x) then to_char(m.m_end, 'HH24:MI') end
    )::text,
    m.m_attend_open::integer,
    m.m_attend_close::integer
  from merged m
  cross join lateral unnest(m.m_periods) as p(period)
  where m.m_wday is not null
  order by 4, 5;
end;
$$;

revoke all on function public.get_effective_timetable(uuid) from public, anon;
grant execute on function public.get_effective_timetable(uuid) to authenticated, service_role;
