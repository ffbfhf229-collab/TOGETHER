import { brandSvg, BRAND_COLORS } from './brand-mark.mjs';
/** The same ring on an ink tile: the private console is recognisable at a glance. */
export const ADMIN_MARK = Object.freeze({ background: BRAND_COLORS.ink, front: BRAND_COLORS.white, back: '#8f66ff' });
export const adminSvg = (options = {}) => brandSvg({ ...ADMIN_MARK, ...options });
