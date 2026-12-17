-- 0070: iCell text messages (one-to-one). Separate from iConnecto chats, so iCell-only accounts never touch iConnecto messaging.
-- Send allowed when: sender added the recipient as an iCell contact, or the recipient already messaged the sender; never when blocked.
-- Reading: only the two people. Recipient can only mark read_at. Rate limit: 60 messages / minute / sender.
-- Helper (security definer) so the insert policy can look at messages without the policy referring to its own table.
create table if not exists public.icell_messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body         text not null,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  constraint icell_messages_not_self check (sender_id <> recipient_id),
  constraint icell_messages_body_len check (char_length(btrim(body)) between 1 and 2000)
);
create index if not exists icell_messages_recipient_idx on public.icell_messages (recipient_id, created_at desc);
create index if not exists icell_messages_sender_idx on public.icell_messages (sender_id, created_at desc);

alter table public.icell_messages enable row level security;
revoke all on public.icell_messages from anon, authenticated;
grant select on public.icell_messages to authenticated;
grant insert (recipient_id, body) on public.icell_messages to authenticated;
grant update (read_at) on public.icell_messages to authenticated;

create or replace function public.icell_has_messaged(p_from uuid, p_to uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.icell_messages m where m.sender_id = p_from and m.recipient_id = p_to);
$$;
revoke all on function public.icell_has_messaged(uuid, uuid) from public, anon;
grant execute on function public.icell_has_messaged(uuid, uuid) to authenticated;

drop policy if exists icell_messages_select on public.icell_messages;
create policy icell_messages_select on public.icell_messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
drop policy if exists icell_messages_insert on public.icell_messages;
create policy icell_messages_insert on public.icell_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and not public.is_blocked_between(sender_id, recipient_id)
    and (
      exists (select 1 from public.icell_contacts c where c.owner_id = (select auth.uid()) and c.contact_id = recipient_id)
      or public.icell_has_messaged(recipient_id, (select auth.uid()))
    )
  );
drop policy if exists icell_messages_mark_read on public.icell_messages;
create policy icell_messages_mark_read on public.icell_messages for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

drop trigger if exists zz_rate_limit on public.icell_messages;
create trigger zz_rate_limit before insert on public.icell_messages
  for each row execute function app_guard.rate_limit_guard('sender_id','60','1 minute');

alter publication supabase_realtime add table public.icell_messages;

-- An iCell-only person is visible to someone who exchanged a message with them (so the chat can show a name).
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
      or exists (select 1 from public.icell_messages m
                 where (m.sender_id = (select auth.uid()) and m.recipient_id = profiles.id)
                    or (m.recipient_id = (select auth.uid()) and m.sender_id = profiles.id))
    )
  )
);
