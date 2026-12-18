-- 0073: iCell now has its own Supabase project, so everything iCell-related is removed from this database.
-- Restores profiles_select, can_message, get_or_create_dm, handle_new_user and ensure_my_profile to their pre-iCell definitions.
-- Existing iConnecto messages are kept; only the messages.via marker column is dropped.

-- 1. Policy and functions first, so nothing depends on the iCell tables or columns any more.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or not exists (select 1 from public.deactivated_accounts d where d.user_id = profiles.id)
);

create or replace function public.can_message(p_sender uuid, p_recipient uuid, p_chat uuid default null)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select
    case coalesce((select who_can_message from public.profiles where id = p_recipient), 'everyone')
      when 'everyone' then true
      when 'followers' then exists (select 1 from public.friendships f where f.user_id = p_sender and f.friend_id = p_recipient)
      else false
    end
    or (p_chat is not null and exists (select 1 from public.messages m where m.chat_id = p_chat and m.sender_id = p_recipient));
$$;

create or replace function public.get_or_create_dm(p_other uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_chat uuid;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_other is null or p_other = v_me then raise exception 'invalid recipient'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then raise exception 'user not found'; end if;
  if public.is_blocked_between(v_me, p_other) then raise exception 'messaging is not available'; end if;

  perform pg_advisory_xact_lock(hashtext(least(v_me::text, p_other::text) || greatest(v_me::text, p_other::text)));

  select c.id into v_chat
    from public.chats c
   where not c.is_group
     and exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id = v_me)
     and exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id = p_other)
   limit 1;

  if v_chat is null then
    insert into public.chats default values returning id into v_chat;
    insert into public.chat_members (chat_id, user_id) values (v_chat, v_me), (v_chat, p_other);
  end if;
  return v_chat;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare uname text;
begin
  uname := public.make_username(
    coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), split_part(coalesce(new.email, ''), '@', 1)),
    new.id);
  insert into public.profiles (id, username, display_name)
  values (new.id, uname, coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), uname))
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
  insert into public.profiles (id, username, display_name)
  values (uid, uname, coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), uname))
  on conflict (id) do nothing;
  select * into p from public.profiles where id = uid;
  return p;
end $$;

-- 2. iCell tables, their realtime registration and functions.
alter publication supabase_realtime drop table public.icell_calls, public.icell_call_signals, public.icell_messages;
drop table if exists public.icell_call_signals, public.icell_calls, public.icell_contacts, public.icell_messages, public.icell_push_tokens;
drop function if exists public.icell_calls_validate();
drop function if exists public.icell_push_notify();
drop function if exists public.icell_has_messaged(uuid, uuid);
drop function if exists public.icell_is_only(uuid);
drop function if exists public.icell_register_push_token(text);
drop function if exists public.icell_unregister_push_token(text);
drop function if exists public.icell_search_people(text);
drop function if exists public.activate_iconnecto();

-- 3. Columns added for the iCell bridge.
alter table public.messages drop constraint if exists messages_via_check;
alter table public.messages drop column if exists via;
alter table public.profiles drop column if exists icell_only;
