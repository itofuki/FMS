-- 英語対応（Issue #18）: 授業の予定の英語の文言と、通知の言語
--
-- 1. 授業の予定（class_events）の英語の文言を、翻訳の表（class_event_translations）に持つ。
--    主キーは「元の行の id と言語」。英語の訳がないときは日本語を出す。
--    翻訳するのは、管理者が書く文章（休みの名前・臨時授業の名前・メモ）だけ。
--    LMS の授業名は LMS の文言なので、翻訳しない。
-- 2. 読み出し（get_class_exceptions・get_school_breaks）に言語（p_lang。既定は 'ja'）を足す。
--    返す形は同じで、name・note を、その言語の訳があれば訳にする。
-- 3. プッシュ通知の購読（端末ごと）に言語を持つ。通知の文言は、端末ごとにその言語で作る。

-- ------------------------------------------------------------
-- 1. 授業の予定の翻訳
-- ------------------------------------------------------------
create table if not exists public.class_event_translations (
  event_id bigint not null references public.class_events(id) on delete cascade,
  lang text not null check (lang in ('en')),
  name text check (char_length(name) <= 100),
  note text check (char_length(note) <= 200),
  primary key (event_id, lang)
);

alter table public.class_event_translations enable row level security;

-- 読むのはログイン中の全員（元の表と同じ）。書くのは管理者（管理者・開発者）だけ
drop policy if exists "class_event_translations readable by signed-in users" on public.class_event_translations;
create policy "class_event_translations readable by signed-in users"
  on public.class_event_translations for select
  to authenticated
  using (true);

drop policy if exists "class_event_translations writable by admins" on public.class_event_translations;
create policy "class_event_translations writable by admins"
  on public.class_event_translations for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.class_event_translations to authenticated;

-- ------------------------------------------------------------
-- 2. 読み出しに言語を足す（引数が変わるので、前の形は消して作り直す。
--    前の呼び方（p_lang なし）は、既定の 'ja' でそのまま使える）
-- ------------------------------------------------------------
drop function if exists public.get_class_exceptions(uuid, date, date);

create function public.get_class_exceptions(p_user_id uuid, p_from date, p_to date, p_lang text default 'ja')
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
      coalesce(nullif(t.note, ''), nullif(e.note, ''))::text,
      c.attendance_id
    from public.class_events e
    join public.user_lms_courses c on c.user_id = p_user_id and c.course_id = e.course_id
    left join public.class_event_translations t on t.event_id = e.id and t.lang = p_lang
    where e.kind <> 'break'
      and e.start_date between p_from and p_to
      and (e.course_code is null or e.course_code = v_course_code)
    order by e.course_id, e.start_date, (e.course_code is null), e.id
  )
  union all
  select
    x.id,
    (-x.id)::integer,
    coalesce(nullif(t.name, ''), x.name)::text,
    x.start_date,
    'extra'::text,
    x.periods,
    x.period_times,
    nullif(x.classroom, '')::text,
    coalesce(nullif(t.note, ''), nullif(x.note, ''))::text,
    null::integer
  from public.class_events x
  left join public.class_event_translations t on t.event_id = x.id and t.lang = p_lang
  where x.kind = 'extra' and x.course_id is null
    and x.start_date between p_from and p_to
    and (x.course_code is null or x.course_code = v_course_code);
end;
$$;

revoke all on function public.get_class_exceptions(uuid, date, date, text) from public, anon;
grant execute on function public.get_class_exceptions(uuid, date, date, text) to authenticated, service_role;

drop function if exists public.get_school_breaks(uuid, date, date);

create function public.get_school_breaks(p_user_id uuid, p_from date, p_to date, p_lang text default 'ja')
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
  select b.id, coalesce(nullif(t.name, ''), b.name)::text, b.start_date, b.end_date,
         coalesce(nullif(t.note, ''), nullif(b.note, ''))::text
  from public.class_events b
  left join public.class_event_translations t on t.event_id = b.id and t.lang = p_lang
  where b.kind = 'break'
    and b.start_date <= p_to and b.end_date >= p_from
    and (b.course_code is null or b.course_code = v_course_code)
  order by b.start_date, b.id;
end;
$$;

revoke all on function public.get_school_breaks(uuid, date, date, text) from public, anon;
grant execute on function public.get_school_breaks(uuid, date, date, text) to authenticated, service_role;

-- ------------------------------------------------------------
-- 3. プッシュ通知の購読に言語を持つ（端末で開いている画面の言語。既定は日本語）
-- ------------------------------------------------------------
alter table public.push_subscriptions
  add column if not exists lang text not null default 'ja' check (lang in ('ja', 'en'));

drop function if exists public.register_push_subscription(jsonb, text);

create function public.register_push_subscription(p_subscription jsonb, p_user_agent text default null, p_lang text default 'ja')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_endpoint text := p_subscription->>'endpoint';
  v_lang text := case when p_lang = 'en' then 'en' else 'ja' end;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if v_endpoint is null or v_endpoint !~ '^https://' then
    raise exception 'invalid subscription';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, subscription, user_agent, lang)
  values (auth.uid(), v_endpoint, p_subscription, p_user_agent, v_lang)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        subscription = excluded.subscription,
        user_agent = excluded.user_agent,
        lang = excluded.lang,
        updated_at = now();
end;
$$;

revoke all on function public.register_push_subscription(jsonb, text, text) from public, anon;
grant execute on function public.register_push_subscription(jsonb, text, text) to authenticated;
