export const SOUND_CATEGORIES = ['messages', 'discovery', 'friends', 'communities', 'notifications', 'interactions', 'feedback', 'calls'];
export const SOUND_EVENTS = {
  send: ['messages', 'interactions'], receive: ['messages', 'notifications'],
  discovery: ['discovery', 'interactions'], match: ['discovery', 'notifications'],
  friend: ['friends', 'notifications'], community: ['communities', 'notifications'],
  invite: ['communities', 'notifications'], notification: ['notifications'],
  interaction: ['interactions'], success: ['feedback', 'interactions'], error: ['feedback', 'interactions'], call: ['calls', 'notifications'],
};
export function normalizeSound(value) {
  const raw = value && typeof value === 'object' ? value : {};
  return { enabled: raw.enabled !== false, volume: typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : .3,
    categories: Object.fromEntries(SOUND_CATEGORIES.map(k => [k, raw.categories?.[k] !== false])) };
}
export function soundAllowed(event, prefs, unlocked) {
  return !!(unlocked && prefs.enabled && prefs.volume > 0 && SOUND_EVENTS[event]?.every(k => prefs.categories[k]));
}
