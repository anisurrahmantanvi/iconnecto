/**
 * Where things are in the app. iConnecto AI gets this list with a settings question so it can say where to go,
 * and may add a [[go:/route|Label]] marker that the chat turns into a "Go" button.
 * Only screens that really exist are listed (see App.tsx routes). A marker whose route is not here is ignored.
 */
import { SETTINGS_SECTIONS } from '@/pages/settings/settingsMenu'

export interface AppPlace { to: string; label: string; where: string; about: string }

const CURATED: AppPlace[] = [
  { to: '/settings', label: 'Settings', where: 'Menu > Settings', about: 'all settings' },
  { to: '/settings/account', label: 'Account Center', where: 'Settings > Account Center', about: 'account, email, password, delete account' },
  { to: '/settings/profile', label: 'Edit profile', where: 'Settings > Profile Details', about: 'name, username, bio, profile photo' },
  { to: '/settings/privacy', label: 'Privacy', where: 'Settings > Audience Settings', about: 'private account, who can message or comment, active status, profile lock' },
  { to: '/settings/change-password', label: 'Change password', where: 'Settings > Account Center > Password', about: 'change password' },
  { to: '/settings/change-email', label: 'Change email', where: 'Settings > Account Center > Email', about: 'change email' },
  { to: '/settings/two-factor', label: 'Two-factor authentication', where: 'Settings > Security & Privacy', about: 'extra login protection (2FA)' },
  { to: '/settings/login-activity', label: 'Login activity', where: 'Settings > Login & Devices', about: 'where you logged in' },
  { to: '/settings/devices', label: 'Devices', where: 'Settings > Login & Devices', about: 'logged-in devices, log out from all devices' },
  { to: '/settings/security-alerts', label: 'Security alerts', where: 'Settings > Login & Devices', about: 'suspicious login alerts' },
  { to: '/settings/blocked', label: 'Blocked accounts', where: 'Settings > Security & Privacy', about: 'block or unblock people' },
  { to: '/settings/restricted', label: 'Restricted accounts', where: 'Settings > Security & Privacy', about: 'restrict people' },
  { to: '/settings/close-friends', label: 'Close friends', where: 'Settings > Close Friends', about: 'close friends list' },
  { to: '/settings/notification-prefs', label: 'Notification preferences', where: 'Settings > Notifications', about: 'notifications, quiet mode' },
  { to: '/settings/display', label: 'Accessibility & media', where: 'Settings > Preferences', about: 'font size, reduced motion, high contrast, data usage, autoplay' },
  { to: '/settings/hidden-words', label: 'Hidden words', where: 'Settings > Hidden Words', about: 'filter offensive words and comments' },
  { to: '/settings/activity', label: 'Activity log', where: 'Settings > Activity', about: 'your posts, comments, reactions' },
  { to: '/settings/search-history', label: 'Search history', where: 'Settings > Activity', about: 'clear search history' },
  { to: '/settings/favorites', label: 'Favorites', where: 'Settings > Feed Preferences', about: 'favorite accounts' },
  { to: '/settings/hidden-posts', label: 'Hidden posts', where: 'Settings > Feed Preferences', about: 'posts you hid' },
  { to: '/settings/snoozed', label: 'Snoozed accounts', where: 'Settings > Feed Preferences', about: 'snoozed accounts' },
  { to: '/settings/your-data', label: 'Your data', where: 'Settings > Your Information', about: 'download or export your data' },
  { to: '/settings/media', label: 'My media', where: 'Settings > Your Information', about: 'manage uploaded photos and videos' },
  { to: '/settings/deactivate', label: 'Deactivate account', where: 'Settings > Your Information', about: 'temporarily deactivate account' },
  { to: '/settings/insights', label: 'Creator insights', where: 'Settings > Creator Tools', about: 'post performance' },
  { to: '/settings/copy-text', label: 'Copy text', where: 'Settings > Preferences', about: 'copy text tools' },
  { to: '/settings/wellbeing', label: 'Wellbeing', where: 'Settings', about: 'time and wellbeing' },
  { to: '/settings/help', label: 'Help Center', where: 'Settings > Help & Legal', about: 'help, FAQ, community guidelines' },
  { to: '/settings/support/problem', label: 'Report a problem', where: 'Settings > Help & Legal', about: 'report a problem' },
  { to: '/settings/support/bug', label: 'Report a bug', where: 'Settings > Support & Feedback', about: 'report a bug' },
  { to: '/settings/support/feature', label: 'Request a feature', where: 'Settings > Support & Feedback', about: 'suggest a feature' },
  { to: '/settings/about', label: 'About iConnecto', where: 'Settings > Help & Legal', about: 'app version and info' },
  { to: '/message-settings', label: 'Message settings', where: 'Messages > settings', about: 'chat settings' },
  { to: '/message-settings/privacy', label: 'Message privacy', where: 'Messages > settings > Privacy', about: 'read receipts, typing status, online status' },
  { to: '/message-settings/themes', label: 'Chat themes', where: 'Messages > settings', about: 'chat colours and themes' },
  { to: '/message-settings/wallpaper', label: 'Chat wallpaper', where: 'Messages > settings', about: 'chat wallpaper' },
  { to: '/message-settings/archived', label: 'Archived chats', where: 'Messages > settings', about: 'archived chats' },
  { to: '/messages?requests=1', label: 'Message requests', where: 'Messages', about: 'message requests from people you do not follow' },
  { to: '/friend-requests', label: 'Friend requests', where: 'Friends', about: 'friend requests' },
  { to: '/deals', label: 'Safe Deal', where: 'Discover > search "Safe Deal"', about: 'a mediator joins a deal' },
]

/** Screens added to the Settings menu later are picked up here by themselves, so this list cannot fall behind. */
const known = new Set(CURATED.map((p) => p.to))
const FROM_MENU: AppPlace[] = []
for (const sec of SETTINGS_SECTIONS) {
  for (const it of sec.items) {
    if (!it.to || known.has(it.to)) continue
    known.add(it.to)
    FROM_MENU.push({ to: it.to, label: it.title, where: `Settings > ${sec.title}`, about: it.title })
  }
}
export const APP_PLACES: AppPlace[] = [...CURATED, ...FROM_MENU]

const ALLOWED = new Set(APP_PLACES.map((p) => p.to))
export const isKnownPlace = (to: string): boolean => ALLOWED.has(to)
export const placeLabel = (to: string): string => APP_PLACES.find((p) => p.to === to)?.label ?? 'Open'

/** Does this message sound like "where is a setting / how do I change X"? Only then is the map sent (saves AI quota). */
const ASKS_RE = /(setting|সেটিং|privacy|প্রাইভেসি|password|পাসওয়ার্ড|block|ব্লক|notification|নোটিফিকেশন|account|অ্যাকাউন্ট|একাউন্ট|কোথায়|কীভাবে|কিভাবে|কি করে|where|how (do|can) i|change|বদল|পরিবর্তন|delete|ডিলিট|মুছ|online|অনলাইন|active status|last seen|read receipt|theme|থিম|wallpaper|ওয়ালপেপার|two.?factor|2fa|login|লগইন|logout|লগআউট|deactivate|download my|font|ফন্ট|go to|যেতে|খুলব|খুলবো)/i
export const asksAboutSettings = (t: string): boolean => ASKS_RE.test(t)

/** Text put in front of the user's question (never shown to the user). */
export function settingsContext(): string {
  const list = APP_PLACES.map((p) => `- ${p.label} | ${p.where} | ${p.about} | route ${p.to}`).join('\n')
  return [
    '[App guide for you, the assistant. Do not repeat this block.]',
    'If the user asks where a setting is or how to change something in iConnecto, answer in their language in 1-3 short steps using the path ("Settings > ..."), and end with ONE or TWO buttons written exactly as [[go:ROUTE|Label]] using only routes from this list.',
    'If the thing is not in this list, say that it is not available in the app yet. Never invent a route or a setting.',
    list,
    '[End of guide. The user question follows.]',
  ].join('\n')
}

const MARK = /\[\[go:([^\]|]+)\|([^\]]*)\]\]/g
/** Splits a reply into text and the Go buttons found in it (only known routes become buttons). */
export function splitGo(reply: string): { text: string; go: { to: string; label: string }[] } {
  const go: { to: string; label: string }[] = []
  const text = reply.replace(MARK, (_m, to: string, label: string) => {
    const t = to.trim()
    if (isKnownPlace(t) && !go.some((g) => g.to === t) && go.length < 3) go.push({ to: t, label: label.trim().slice(0, 40) || placeLabel(t) })
    return ''
  }).replace(/\[\[go:[^\]]*\]?\]?/g, '').replace(/\n{3,}/g, '\n\n').trim()
  return { text, go }
}
