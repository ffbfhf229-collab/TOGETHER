export type SoundCategory = 'messages' | 'discovery' | 'friends' | 'communities' | 'notifications' | 'interactions' | 'feedback' | 'calls';
export type SoundEvent = 'send' | 'receive' | 'discovery' | 'match' | 'friend' | 'community' | 'invite' | 'notification' | 'interaction' | 'success' | 'error' | 'call';
export type SoundPreferences = { enabled: boolean; volume: number; categories: Record<SoundCategory, boolean> };
export const SOUND_CATEGORIES: SoundCategory[];
export const SOUND_EVENTS: Record<SoundEvent, SoundCategory[]>;
export function normalizeSound(value?: unknown): SoundPreferences;
export function soundAllowed(event: SoundEvent, prefs: SoundPreferences, unlocked: boolean): boolean;
