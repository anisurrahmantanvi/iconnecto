import { supabase } from '@/lib/supabase'
import { PROFILE_LITE } from '@/lib/api'
import type { ProfileLite } from '@/types/db'

export type PostPerson = { post_id: string; user_id: string; kind: 'tag' | 'collab'; status: 'pending' | 'accepted'; profile: ProfileLite | null }
export type PersonPick = { userId: string; kind: 'tag' | 'collab' }

/** People tagged in / co-authoring the given posts (what the viewer is allowed to see). Never throws: a missing table just means "nobody". */
export async function fetchPostPeople(postIds: string[]): Promise<Map<string, PostPerson[]>> {
  const out = new Map<string, PostPerson[]>()
  if (!postIds.length) return out
  const res = await supabase.from('post_people').select(`post_id, user_id, kind, status, profile:profiles!user_id(${PROFILE_LITE})`).in('post_id', postIds)
  if (res.error) return out
  for (const r of (res.data ?? []) as unknown as PostPerson[]) {
    const list = out.get(r.post_id) ?? []
    list.push(r)
    out.set(r.post_id, list)
  }
  return out
}

export async function addPostPeople(postId: string, picks: PersonPick[]): Promise<void> {
  if (!picks.length) return
  const rows = picks.map((p) => ({ post_id: postId, user_id: p.userId, kind: p.kind, status: p.kind === 'collab' ? 'pending' : 'accepted' }))
  const { error } = await supabase.from('post_people').insert(rows)
  if (error) throw new Error(error.message)
}

export async function answerCollab(postId: string, userId: string, accept: boolean): Promise<void> {
  const res = accept
    ? await supabase.from('post_people').update({ status: 'accepted' }).eq('post_id', postId).eq('user_id', userId)
    : await supabase.from('post_people').delete().eq('post_id', postId).eq('user_id', userId)
  if (res.error) throw new Error(res.error.message)
}

/** Remove yourself from a post you were tagged in. */
export const removeMyTag = (postId: string, userId: string) => answerCollab(postId, userId, false)

export async function collabPostIds(userId: string): Promise<string[]> {
  const res = await supabase.from('post_people').select('post_id').eq('user_id', userId).eq('kind', 'collab').eq('status', 'accepted')
  return res.error ? [] : ((res.data ?? []) as { post_id: string }[]).map((r) => r.post_id)
}
