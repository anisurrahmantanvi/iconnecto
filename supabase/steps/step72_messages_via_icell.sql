-- 0074: a message sent from the iCell app is marked via = 'icell', so iConnecto can show a small "ic" mark on it.
-- Cosmetic only (nothing is authorized by it). Null means the message was sent from iConnecto.
-- (Restores the column that 0073 removed; iCell now has its own project and reaches this one through a linked iConnecto login.)
alter table public.messages add column if not exists via text;
alter table public.messages drop constraint if exists messages_via_check;
alter table public.messages add constraint messages_via_check check (via is null or via = 'icell');
grant insert (via) on public.messages to authenticated;
