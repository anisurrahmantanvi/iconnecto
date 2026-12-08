-- 0066: tag friends in a post, and invite a friend as a co-author ("collab"). Additive; posts is untouched.
create table if not exists public.post_people (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('tag','collab')),
  status text not null default 'accepted' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_people_user_idx on public.post_people(user_id, status);
alter table public.post_people enable row level security;
revoke all on public.post_people from public, anon, authenticated;
grant select, insert, delete on public.post_people to authenticated;
grant update (status) on public.post_people to authenticated;

drop policy if exists pp_select on public.post_people;
create policy pp_select on public.post_people for select to authenticated using (
  user_id = (select auth.uid())
  or exists (select 1 from public.posts p where p.id = post_id and p.author_id = (select auth.uid()))
  or (status = 'accepted' and exists (select 1 from public.posts p where p.id = post_id))
);
drop policy if exists pp_insert on public.post_people;
create policy pp_insert on public.post_people for insert to authenticated with check (
  exists (select 1 from public.posts p where p.id = post_id and p.author_id = (select auth.uid()) and p.community_id is null)
  and user_id <> (select auth.uid())
  and exists (select 1 from public.friendships f where f.user_id = (select auth.uid()) and f.friend_id = post_people.user_id)
  and not public.is_blocked_between((select auth.uid()), post_people.user_id)
  and ((kind = 'tag' and status = 'accepted') or (kind = 'collab' and status = 'pending'))
  and (select count(*) from public.post_people x where x.post_id = post_people.post_id) < 10
);
drop policy if exists pp_update on public.post_people;
create policy pp_update on public.post_people for update to authenticated
  using (user_id = (select auth.uid()) and kind = 'collab' and status = 'pending')
  with check (user_id = (select auth.uid()) and kind = 'collab' and status = 'accepted');
drop policy if exists pp_delete on public.post_people;
create policy pp_delete on public.post_people for delete to authenticated using (
  user_id = (select auth.uid())
  or exists (select 1 from public.posts p where p.id = post_id and p.author_id = (select auth.uid()))
);

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow','like','comment','reply','community_join','follow_request','friend_request','friend_accepted','security_alert','tagged','collab_invite')) not valid;

create or replace function public.trg_notify_post_people() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_author uuid;
begin
  select author_id into v_author from public.posts where id = new.post_id;
  perform public.notify(new.user_id, v_author, case when new.kind = 'collab' then 'collab_invite' else 'tagged' end, new.post_id);
  return null;
end $$;
revoke execute on function public.trg_notify_post_people() from public, anon, authenticated;
drop trigger if exists notify_post_people on public.post_people;
create trigger notify_post_people after insert on public.post_people for each row execute function public.trg_notify_post_people();
