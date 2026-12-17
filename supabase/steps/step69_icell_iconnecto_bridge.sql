-- 0071: bridge rules between iCell and iConnecto messaging.
-- * iConnecto chats (chats / messages) exist only between accounts that have iConnecto switched on (profiles.icell_only = false).
-- * iCell-only accounts talk through icell_messages. An iCell message to an active iConnecto account is refused
--   (use the iConnecto chat instead) unless that person already messaged you through iCell, so a reply always reaches them.
create or replace function public.icell_is_only(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select icell_only from public.profiles where id = p_user), false);
$$;
revoke all on function public.icell_is_only(uuid) from public, anon;
grant execute on function public.icell_is_only(uuid) to authenticated;

create or replace function public.can_message(p_sender uuid, p_recipient uuid, p_chat uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select
    not public.icell_is_only(p_sender) and not public.icell_is_only(p_recipient)
    and (
      case coalesce((select who_can_message from public.profiles where id = p_recipient), 'everyone')
        when 'everyone' then true
        when 'followers' then exists (select 1 from public.friendships f where f.user_id = p_sender and f.friend_id = p_recipient)
        else false
      end
      or (p_chat is not null and exists (select 1 from public.messages m where m.chat_id = p_chat and m.sender_id = p_recipient))
    );
$$;

create or replace function public.get_or_create_dm(p_other uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_chat uuid;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_other is null or p_other = v_me then raise exception 'invalid recipient'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then raise exception 'user not found'; end if;
  if public.is_blocked_between(v_me, p_other) then raise exception 'messaging is not available'; end if;
  if public.icell_is_only(v_me) or public.icell_is_only(p_other) then raise exception 'messaging is not available'; end if;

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

drop policy if exists icell_messages_insert on public.icell_messages;
create policy icell_messages_insert on public.icell_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and not public.is_blocked_between(sender_id, recipient_id)
    and (
      exists (select 1 from public.icell_contacts c where c.owner_id = (select auth.uid()) and c.contact_id = recipient_id)
      or public.icell_has_messaged(recipient_id, (select auth.uid()))
    )
    and (
      public.icell_is_only(recipient_id)
      or public.icell_has_messaged(recipient_id, (select auth.uid()))
    )
  );
