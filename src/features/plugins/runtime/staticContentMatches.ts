import manifest from '../../../../manifest.json';

/** Required hosts where this distribution already installs the plugin host. */
export const STATIC_CONTENT_MATCHES: readonly string[] =
  manifest.content_scripts.find(({ js }) => js.includes('src/pages/content/index.tsx'))?.matches ??
  [];
