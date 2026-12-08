-- 0065: "for you" ordering of reels: engagement (likes/comments/views) with recency decay, boosted for friends and creators you liked before, pushed down if already liked. Plain SQL ranking, RLS applies.
create or replace function public.recommended_reel_ids(p_limit integer default 12, p_offset integer default 0)
returns table (id uuid)
language sql stable security invoker set search_path = public as $$
  with liked_authors as (
    select r.author_id, count(*) n from public.reel_likes l join public.reels r on r.id = l.reel_id
    where l.user_id = auth.uid() group by r.author_id
  )
  select r.id
  from public.reels r
  left join liked_authors la on la.author_id = r.author_id
  where not public.is_blocked_between(auth.uid(), r.author_id)
  order by (
      (r.like_count * 3 + r.comment_count * 4 + r.view_count * 0.2 + 1)
      / power(extract(epoch from (now() - r.created_at)) / 3600.0 + 2, 1.2)
      * (1 + least(coalesce(la.n,0), 5) * 0.4)
      * (case when exists (select 1 from public.friendships f where f.user_id = auth.uid() and f.friend_id = r.author_id) then 1.5 else 1 end)
      * (case when exists (select 1 from public.reel_likes x where x.reel_id = r.id and x.user_id = auth.uid()) then 0.3 else 1 end)
    ) desc, r.created_at desc
  limit least(greatest(coalesce(p_limit,12),1),30) offset greatest(coalesce(p_offset,0),0);
$$;
revoke execute on function public.recommended_reel_ids(integer, integer) from public, anon;
grant execute on function public.recommended_reel_ids(integer, integer) to authenticated;
