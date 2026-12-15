-- DB の掃除と、関数の安全の設定（#45）

-- 1. 毎分の通知の実行記録（cron.job_run_details）は消されずにたまる（1 日に約 2MB）。
--    無料枠（500MB）を圧迫しないように、毎日 7 日より古い記録を消す。
select cron.schedule(
  'purge-cron-history',
  '30 19 * * *',  -- 毎日 日本時間の 4:30
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);

-- 2. get_user_role は security definer なので、検索する場所（search_path）を固定する。
--    （固定しないと、ほかの場所に同じ名前の表を置かれたときに、そちらを読んでしまうおそれがある）
alter function public.get_user_role() set search_path = public;
