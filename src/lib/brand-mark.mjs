/**
 * The TOGETHER mark: two waves that close into one ring.
 *
 * Traced from the owner's supplied icon (docs/brand/together-ring/source-icon.webp)
 * and centred on a 1024 grid. Every distribution asset and the inline logo use
 * these two paths. The back wave runs a little way underneath the front one, so
 * no hairline shows where they meet: always draw BACK_PATH first.
 */
export const BRAND_NAME = 'Together Ring';
export const BRAND_VERSION = 'together-ring-1';
export const BRAND_COLORS = Object.freeze({ violet: '#5a14fb', lilac: '#dac1fc', white: '#ffffff', ink: '#14161a', mist: '#e8e4f2' });

export const FRONT_PATH = 'M314.6 640.8C280.4 628.9 253.8 606.5 236.6 574.5C184.2 477.1 232.6 351 310.7 282.3C379.1 222.2 477.5 197.1 565.8 220C587.5 225.6 608.6 234.2 628.2 245C638 250.4 647.2 256.6 657.9 260.2C711 278.2 745.5 225.6 773.8 230.1C793.6 233.2 788.4 258.3 785.3 271.8C777.2 308.1 758.3 344.4 730.3 368.9C676 404.8 635.2 361.4 584.8 343.9C569.7 338.6 551.5 336.9 536.4 334.5C440 319.2 349.1 384 332.1 480.2C315.1 576.4 378.3 668.4 474.2 687C457 683.7 441 682.2 424.8 676.2C382.7 660.7 363.4 639.5 314.6 640.8Z';
export const BACK_PATH = 'M730.3 368.9C741.5 378.2 752.8 387 762.2 398.5C776.6 416 787.5 436.4 795.1 457.8C839.2 581 768.8 725.8 654.2 782.5C585.7 816.4 503.9 822.1 431.5 797.7C400.8 787.3 361.5 759.5 333.4 757C297.8 753.8 258.1 797.7 239.1 793.2C219.7 788.6 233.1 754.7 237 742.6C247.7 708.7 261.9 667.1 294.8 648.6C301 645.1 308.4 643.1 314.6 640.8L324 630.6 337.7 631.5 350 633.5 361 636.8 371.3 640.7 379.9 646.1 388.3 652.1 396.1 657.5 404.5 662.7 413 667.2 421.7 671.9 431 676 436.7 675.3C500.3 703.2 574.3 691.7 626.5 645.9C678.6 600.1 699.7 528.3 680.4 461.6C661.1 394.9 605 345.3 536.4 334.5L586.8 334.3 596.6 338 606.4 341.9 615.4 346.1 624.4 350.7 633.3 355.2 641.5 359.5 650 363.7 658.3 367 667.7 370.1 677.7 372.2 687.8 373.3 698.4 372.6 707.3 370.4 714.8 367.3Z';
/** Tight crop for inline use. */
export const MARK_VIEWBOX = '196 196 632 632';

/**
 * @param {{ background?: string, front?: string, back?: string, mono?: boolean, scale?: number, rounded?: boolean, tight?: boolean }} [options]
 * `scale` enlarges (tab and taskbar sizes) or shrinks (Android layers) the ring
 * around the centre; `rounded` gives the tile soft corners where the platform
 * does not mask the icon itself.
 */
export function brandSvg({ background = BRAND_COLORS.violet, front = BRAND_COLORS.white, back = BRAND_COLORS.lilac, mono = false, scale = 1, rounded = false, tight = false } = {}) {
  const offset = +(512 - 512 * scale).toFixed(2);
  const open = scale === 1 ? '<g>' : `<g transform="translate(${offset} ${offset}) scale(${scale})">`;
  const tile = background ? `<rect width="1024" height="1024"${rounded ? ' rx="232"' : ''} fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${tight ? MARK_VIEWBOX : '0 0 1024 1024'}">${tile}${open}<path d="${BACK_PATH}" fill="${mono ? front : back}"/><path d="${FRONT_PATH}" fill="${front}"/></g></svg>`;
}
