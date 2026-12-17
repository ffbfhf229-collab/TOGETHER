export const BRAND_NAME: string;
export const BRAND_VERSION: string;
export const BRAND_COLORS: Readonly<{ violet: string; lilac: string; white: string; ink: string; mist: string }>;
export const FRONT_PATH: string;
export const BACK_PATH: string;
export const MARK_VIEWBOX: string;
export function brandSvg(options?: { background?: string; front?: string; back?: string; mono?: boolean; scale?: number; rounded?: boolean; tight?: boolean }): string;
