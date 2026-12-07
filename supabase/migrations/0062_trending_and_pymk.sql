-- 0062: trending hashtags + "people you may know" (mutual friends). Additive, read-only functions, RLS still applies (security invoker).
create or replace function public.trending_tags(p_days integer default 3, p_limit integer default 10)
returns table (tag text, uses bigint)
language sql stable security invoker set search_path = public as $$
  select lower(m[1]) as tag, count(*) as uses
  from public.posts p,
       lateral regexp_matches(p.content, '#([[:alnum:]_]{2,30})', 'g') as m
  where p.created_at > now() - make_interval(days => least(greatest(coalesce(p_days,3),1),30))
    and p.community_id is null
  group by 1
  order by uses desc, tag
  limit least(greatest(coalesce(p_limit,10),1),30);
$$;
revoke execute on function public.trending_tags(integer, integer) from public, anon;
grant execute on function public.trending_tags(integer, integer) to authenticated;

create or replace function public.people_you_may_know(p_limit integer default 20)
returns table (id uuid, username text, display_name text, avatar_url text, mutual integer)
language sql stable security invoker set search_path = public as $$
  with mine as (select friend_id from public.friendships where user_id = auth.uid()),
  cand as (
    select f.friend_id as cid, count(*)::int as mutual
    from public.friendships f join mine on mine.friend_id = f.user_id
    where f.friend_id <> auth.uid()
    group by f.friend_id
  )
  select pr.id, pr.username, pr.display_name, pr.avatar_url, coalesce(c.mutual,0) as mutual
  from public.profiles pr
  left join cand c on c.cid = pr.id
  where pr.id <> auth.uid()
    and not exists (select 1 from public.friendships f where f.user_id = auth.uid() and f.friend_id = pr.id)
    and not exists (select 1 from public.friend_requests r where r.requester_id = auth.uid() and r.target_id = pr.id)
    and not public.is_blocked_between(auth.uid(), pr.id)
  order by coalesce(c.mutual,0) desc, pr.created_at desc
  limit least(greatest(coalesce(p_limit,20),1),50);
$$;
revoke execute on function public.people_you_may_know(integer) from public, anon;
grant execute on function public.people_you_may_know(integer) to authenticated;
