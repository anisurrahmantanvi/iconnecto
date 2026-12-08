import { supabase } from '@/lib/supabase'

export type Collection = { id: string; name: string }

export async function listCollections(): Promise<Collection[]> {
  const { data, error } = await supabase.from('saved_collections').select('id, name').order('created_at', { ascending: true })
  if (error) return []
  return (data ?? []) as Collection[]
}
export async function createCollection(name: string): Promise<Collection> {
  const { data, error } = await supabase.from('saved_collections').insert({ name: name.trim() }).select('id, name').single()
  if (error) throw new Error(/violates row-level security/i.test(error.message) ? 'You can have up to 30 collections.' : error.message)
  return data as Collection
}
export async function deleteCollection(id: string): Promise<void> {
  const { error } = await supabase.from('saved_collections').delete().eq('id', id)
  if (error) throw new Error(error.message)
}
export async function collectionPostIds(collectionId: string): Promise<Set<string>> {
  const { data } = await supabase.from('saved_collection_items').select('post_id').eq('collection_id', collectionId)
  return new Set(((data ?? []) as { post_id: string }[]).map((r) => r.post_id))
}
export async function setInCollection(collectionId: string, postId: string, on: boolean): Promise<void> {
  const res = on
    ? await supabase.from('saved_collection_items').insert({ collection_id: collectionId, post_id: postId })
    : await supabase.from('saved_collection_items').delete().eq('collection_id', collectionId).eq('post_id', postId)
  if (res.error && res.error.code !== '23505') throw new Error(res.error.message)
}
