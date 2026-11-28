import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { nextReleaseVersion } from '../../src/features/plugins/engineVersion';
import { applyPluginEngineRelease, preparePluginEngineRelease } from './pluginEngineRelease';

/** Prepare all version changes before writing any of the release files. */
export function bumpVersionFiles(root: string, explicitVersion?: string) {
  const packagePath = 'package.json';
  const packageSource = readFileSync(join(root, packagePath), 'utf8');
  const currentVersion: string = JSON.parse(packageSource).version;
  const version = explicitVersion ?? nextReleaseVersion(currentVersion);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid version: ${version}`);

  const optionalManifests = ['manifest.json', 'manifest.dev.json'];
  const manifests = optionalManifests.filter((path) => existsSync(join(root, path)));
  const jsonPaths = [packagePath, ...manifests, 'packages/create-voyager-plugin/package.json'];
  const updates = jsonPaths.map((path) => {
    const source = path === packagePath ? packageSource : readFileSync(join(root, path), 'utf8');
    const pattern = /("version"\s*:\s*")[^"]+("\s*)/;
    if (!pattern.test(source)) throw new Error(`Version field not found in ${path}`);
    return { path, source: source.replace(pattern, `$1${version}$2`) };
  });

  const xcodePath = 'Voyager/Voyager.xcodeproj/project.pbxproj';
  const xcodeSource = readFileSync(join(root, xcodePath), 'utf8');
  if (
    !xcodeSource.includes('MARKETING_VERSION =') ||
    !xcodeSource.includes('CURRENT_PROJECT_VERSION =')
  ) {
    throw new Error('Xcode version settings not found');
  }
  updates.push({
    path: xcodePath,
    source: xcodeSource.replace(
      /(MARKETING_VERSION|CURRENT_PROJECT_VERSION) = [^;]+;/g,
      `$1 = ${version};`,
    ),
  });

  const engineRelease = preparePluginEngineRelease(root, version);
  for (const { path, source } of updates) writeFileSync(join(root, path), source);
  applyPluginEngineRelease(engineRelease);
  return {
    currentVersion,
    version,
    updatedPaths: updates.map(({ path }) => path),
    hasProductionManifest: manifests.includes('manifest.json'),
    stampedFiles: engineRelease.updates.length,
  };
}
