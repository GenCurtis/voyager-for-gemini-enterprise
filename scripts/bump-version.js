import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { bumpVersionFiles } from './lib/bumpVersionFiles.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);

try {
  const result = bumpVersionFiles(
    root,
    args.find((arg) => !arg.startsWith('--')),
  );
  console.log(`Updated Voyager from ${result.currentVersion} to ${result.version}.`);
  if (!result.hasProductionManifest) console.warn('manifest.json not found, skipping...');
  for (const path of result.updatedPaths) console.log(`Updated ${path}`);
  if (result.stampedFiles > 0) {
    console.log(`Stamped next as ${result.version} in ${result.stampedFiles} files`);
  }

  // The chat pages and the write-voyager-plugin skill name the Voyager version.
  console.log('Regenerating the creation pages and skill...');
  execSync('bun run skills:build', { stdio: 'inherit' });
  if (!args.includes('--no-format')) execSync('bun run format', { stdio: 'inherit' });
  console.log('Version bump complete!');
} catch (error) {
  console.error('Error bumping version:', error);
  process.exitCode = 1;
}
