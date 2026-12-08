import { supabase } from '@/lib/supabase'

export type Streak = { current: number; longest: number }

/** Counts today as a visit (once per day, server decides) and returns the streak. null = database update missing. */
export async function touchStreak(): Promise<Streak | null> {
  const { data, error } = await supabase.rpc('touch_streak')
  if (error) return null
  const row = (Array.isArray(data) ? data[0] : data) as { current_streak: number; longest_streak: number } | undefined
  return row ? { current: row.current_streak, longest: row.longest_streak } : null
}

export type Badge = { id: string; emoji: string; label: string; hint: string; earned: boolean }

/** Badges are worked out from numbers the app already has; nothing extra is stored. */
export function badgesFor(s: Streak | null, posts: number, followers: number): Badge[] {
  const best = Math.max(s?.longest ?? 0, s?.current ?? 0)
  return [
    { id: 's3', emoji: '🔥', label: '3-day streak', hint: 'Open iConnecto 3 days in a row', earned: best >= 3 },
    { id: 's7', emoji: '🌟', label: '7-day streak', hint: 'Open iConnecto 7 days in a row', earned: best >= 7 },
    { id: 's30', emoji: '👑', label: '30-day streak', hint: 'Open iConnecto 30 days in a row', earned: best >= 30 },
    { id: 'p1', emoji: '✍️', label: 'First post', hint: 'Share your first post', earned: posts >= 1 },
    { id: 'p10', emoji: '📸', label: '10 posts', hint: 'Share 10 posts', earned: posts >= 10 },
    { id: 'f10', emoji: '🤝', label: '10 followers', hint: 'Get 10 followers', earned: followers >= 10 },
  ]
}
