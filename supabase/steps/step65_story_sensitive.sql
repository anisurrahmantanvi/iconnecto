-- 0067: stories can be marked "Sensitive" (shown behind a cover). Once marked, only an admin can unmark it.
alter table public.stories add column if not exists sensitive boolean not null default false;
create or replace function public.stories_keep_sensitive() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.sensitive and not new.sensitive and not (auth.uid() is not null and public.is_app_admin()) then
    new.sensitive := true;
  end if;
  return new;
end $$;
revoke execute on function public.stories_keep_sensitive() from public, anon, authenticated;
drop trigger if exists stories_keep_sensitive on public.stories;
create trigger stories_keep_sensitive before update on public.stories for each row execute function public.stories_keep_sensitive();
