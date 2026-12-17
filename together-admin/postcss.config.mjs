// TOGETHER ADMIN uses plain CSS with design tokens (src/styles). This file stops
// the build from picking up the main app's Tailwind setup in ../postcss.config.mjs.
const config = { plugins: {} };

export default config;
