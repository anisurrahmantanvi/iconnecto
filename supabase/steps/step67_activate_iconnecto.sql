-- 0069: an iCell-only person can switch iConnecto on for their own account.
-- Flips profiles.icell_only to false for the caller only. Same account, same username; nothing is copied.
create or replace function public.activate_iconnecto()
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  update public.profiles set icell_only = false where id = auth.uid() and icell_only;
  return true;
end $$;
revoke all on function public.activate_iconnecto() from public, anon;
grant execute on function public.activate_iconnecto() to authenticated;
