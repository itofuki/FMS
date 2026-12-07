-- 授業の予定を class_events にまとめたとき（20261207000000）に、名前を変えて残しておいた前の表を消す
--
-- しばらく使って問題がないことを確かめた。データはすべて class_events に移してあり、
-- 前の表を読み書きするコード・関数・ビューはない。
drop table if exists public.old_class_exceptions;
drop table if exists public.old_extra_classes;
drop table if exists public.old_school_breaks;
