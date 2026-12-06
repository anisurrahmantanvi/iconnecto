-- 0061: "view once" photos in chat. The file name starts with "once-"; people other than the sender cannot read such files
-- directly any more. They get a short-lived link only from the view-once Edge Function, which allows it once per person.
create table if not exists public.view_once_views (
  message_id uuid not null references public.messages(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (message_id, viewer_id)
);
alter table public.view_once_views enable row level security;
revoke all on public.view_once_views from anon, authenticated;

-- 'new' / 'opened' for the receiver, 'sent' / 'opened' for the sender (opened = at least one person has seen it).
create or replace function public.view_once_state(p_message uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare m record; uid uuid := auth.uid();
begin
  if uid is null then return null; end if;
  select chat_id, sender_id into m from public.messages where id = p_message;
  if m.chat_id is null or not public.is_chat_member(m.chat_id) then return null; end if;
  if m.sender_id = uid then
    return case when exists (select 1 from public.view_once_views where message_id = p_message) then 'opened' else 'sent' end;
  end if;
  return case when exists (select 1 from public.view_once_views where message_id = p_message and viewer_id = uid) then 'opened' else 'new' end;
end;
$$;
revoke all on function public.view_once_state(uuid) from public, anon;
grant execute on function public.view_once_state(uuid) to authenticated;

drop policy if exists chat_media_select on storage.objects;
create policy chat_media_select on storage.objects for select to authenticated using (
  bucket_id = 'chat-media'
  and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       then public.is_chat_member(((storage.foldername(name))[1])::uuid) else false end
  and (storage.filename(name) not like 'once-%' or (storage.foldername(name))[2] = auth.uid()::text));
