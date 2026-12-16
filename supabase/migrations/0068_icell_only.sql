-- 0068: iCell-only accounts.
-- A person who signs up inside iCell (signup_app = 'icell') is marked profiles.icell_only = true.
-- Such a profile is hidden from iConnecto (search, suggestions, discover, profile pages) and shown
-- only to: the person themself, people they have added as a contact, and people they have called / been called by.
-- iCell search finds an iCell-only person only by exact username.
-- Additive: one new column (default false, so every existing account is unchanged). Users cannot edit it
-- (profiles UPDATE is column-granted and this column is not granted).
alter table public.profiles add column if not exists icell_only boolean not null default false;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare uname text;
begin
  uname := public.make_username(
    coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), split_part(coalesce(new.email, ''), '@', 1)),
    new.id);
  insert into public.profiles (id, username, display_name, icell_only)
  values (new.id, uname, coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), uname),
          coalesce(new.raw_user_meta_data ->> 'signup_app', '') = 'icell')
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.ensure_my_profile()
returns public.profiles language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); u auth.users; p public.profiles; uname text;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into p from public.profiles where id = uid;
  if found then return p; end if;
  select * into u from auth.users where id = uid;
  uname := public.make_username(
    coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), split_part(coalesce(u.email, ''), '@', 1)), uid);
  insert into public.profiles (id, username, display_name, icell_only)
  values (uid, uname, coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), uname),
          coalesce(u.raw_user_meta_data ->> 'signup_app', '') = 'icell')
  on conflict (id) do nothing;
  select * into p from public.profiles where id = uid;
  return p;
end $$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or (
    not exists (select 1 from public.deactivated_accounts d where d.user_id = profiles.id)
    and (
      not icell_only
      or exists (select 1 from public.icell_contacts c where c.owner_id = (select auth.uid()) and c.contact_id = profiles.id)
      or exists (select 1 from public.icell_calls k
                 where (k.caller_id = (select auth.uid()) and k.callee_id = profiles.id)
                    or (k.callee_id = (select auth.uid()) and k.caller_id = profiles.id))
    )
  )
);

create or replace function public.icell_search_people(p_query text)
returns table (id uuid, username text, display_name text, avatar_url text, badge text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.badge
  from public.profiles p
  where auth.uid() is not null
    and char_length(trim(p_query)) >= 2
    and p.id <> auth.uid()
    and not public.is_blocked_between(auth.uid(), p.id)
    and not exists (select 1 from public.deactivated_accounts d where d.user_id = p.id)
    and (
      (not p.icell_only and (
         strpos(lower(coalesce(p.username, '')), lower(trim(p_query))) > 0
         or strpos(lower(coalesce(p.display_name, '')), lower(trim(p_query))) > 0))
      or (p.icell_only and lower(coalesce(p.username, '')) = lower(trim(p_query)))
    )
  order by (lower(p.username) = lower(trim(p_query))) desc, p.username
  limit 20;
$$;
revoke all on function public.icell_search_people(text) from public, anon;
grant execute on function public.icell_search_people(text) to authenticated;
