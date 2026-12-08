-- 0064: named collections for saved posts. Private to the owner; saved_posts itself is untouched.
create table if not exists public.saved_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists saved_collections_user_idx on public.saved_collections(user_id);
create table if not exists public.saved_collection_items (
  collection_id uuid not null references public.saved_collections(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (collection_id, post_id)
);
create index if not exists saved_collection_items_user_idx on public.saved_collection_items(user_id, collection_id);
alter table public.saved_collections enable row level security;
alter table public.saved_collection_items enable row level security;
revoke all on public.saved_collections, public.saved_collection_items from public, anon, authenticated;
grant select, insert, delete on public.saved_collections, public.saved_collection_items to authenticated;
drop policy if exists sc_select on public.saved_collections;
drop policy if exists sc_insert on public.saved_collections;
drop policy if exists sc_delete on public.saved_collections;
create policy sc_select on public.saved_collections for select to authenticated using (user_id = (select auth.uid()));
create policy sc_insert on public.saved_collections for insert to authenticated with check (
  user_id = (select auth.uid()) and (select count(*) from public.saved_collections c where c.user_id = (select auth.uid())) < 30);
create policy sc_delete on public.saved_collections for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists sci_select on public.saved_collection_items;
drop policy if exists sci_insert on public.saved_collection_items;
drop policy if exists sci_delete on public.saved_collection_items;
create policy sci_select on public.saved_collection_items for select to authenticated using (user_id = (select auth.uid()));
create policy sci_insert on public.saved_collection_items for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.saved_collections c where c.id = collection_id and c.user_id = (select auth.uid()))
  and exists (select 1 from public.saved_posts s where s.post_id = saved_collection_items.post_id and s.user_id = (select auth.uid())));
create policy sci_delete on public.saved_collection_items for delete to authenticated using (user_id = (select auth.uid()));
