-- 0063: daily visit streak. Only the touch_streak() function can change a row; users can read only their own.
create table if not exists public.user_streaks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_day date
);
alter table public.user_streaks enable row level security;
drop policy if exists user_streaks_select_own on public.user_streaks;
create policy user_streaks_select_own on public.user_streaks for select to authenticated using (user_id = auth.uid());
revoke all on public.user_streaks from public, anon, authenticated;
grant select on public.user_streaks to authenticated;

create or replace function public.touch_streak()
returns table (current_streak integer, longest_streak integer)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Dhaka')::date;
  r public.user_streaks%rowtype;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into r from public.user_streaks where user_id = uid for update;
  if not found then
    insert into public.user_streaks(user_id, current_streak, longest_streak, last_day) values (uid, 1, 1, today)
    returning * into r;
  elsif r.last_day = today then
    null;
  else
    r.current_streak := case when r.last_day = today - 1 then r.current_streak + 1 else 1 end;
    r.longest_streak := greatest(r.longest_streak, r.current_streak);
    update public.user_streaks set current_streak = r.current_streak, longest_streak = r.longest_streak, last_day = today where user_id = uid;
  end if;
  return query select r.current_streak, r.longest_streak;
end $$;
revoke execute on function public.touch_streak() from public, anon;
grant execute on function public.touch_streak() to authenticated;
