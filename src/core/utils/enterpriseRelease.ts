import { repository } from '../../../package.json';

const repo = new URL(repository.url).pathname.slice(1).replace(/\.git$/, '');
export const repositoryUrl = `https://github.com/${repo}`;
export const issueFormUrl = `${repositoryUrl}/issues/new`;
export const releasesUrl = `${repositoryUrl}/releases`;
export const latestReleaseApi = `https://api.github.com/repos/${repo}/releases/latest`;

export function browserReleaseVersion(value?: string | null): string | null {
  return /^(?:enterprise-v)?(\d+\.\d+\.\d+(?:\.\d+)?)$/.exec(value?.trim() ?? '')?.[1] ?? null;
}

export function newerBrowserRelease(latest: string, installed: string): boolean {
  const parts = installed.split('.').map(Number);
  for (const [index, value] of latest.split('.').entries()) {
    const diff = Number(value) - (parts[index] ?? 0);
    if (diff) return diff > 0;
  }
  return false;
}

export function browserReleaseUrl(version: string | null): string {
  return version ? `${releasesUrl}/tag/enterprise-v${version}` : releasesUrl;
}
