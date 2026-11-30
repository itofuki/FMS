-- テスト対策に「穴埋め」の問題形式（fill_blank）を足す。
-- 問題文の答えの部分を「＿＿＿」にし、解く人が答えを入力すると自動で正誤を判定する。
-- 選択肢は持たない（自由記述と同じく choices は null）。

alter table public.quiz_questions
  drop constraint quiz_questions_type_check;
alter table public.quiz_questions
  add constraint quiz_questions_type_check
    check (question_type in ('free_response', 'multiple_choice', 'fill_blank'));

alter table public.quiz_questions
  drop constraint quiz_questions_choices_check;
alter table public.quiz_questions
  add constraint quiz_questions_choices_check
    check (
      (question_type in ('free_response', 'fill_blank') and choices is null)
      or
      (question_type = 'multiple_choice' and jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) >= 2)
    );

-- これまで写真から作った穴埋め（自由記述として「＿＿＿」入りで保存したもの）を、穴埋めにする
update public.quiz_questions
  set question_type = 'fill_blank'
  where question_type = 'free_response' and question like '%＿＿＿%';
