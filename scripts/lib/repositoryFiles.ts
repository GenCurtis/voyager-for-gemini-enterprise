/** Use repository-relative paths with the same separators as reviewed ownership rules. */
export function scanRepositoryFiles(root: string, pattern: string): string[] {
  return Array.from(new Bun.Glob(pattern).scanSync({ cwd: root }), (file) =>
    file.replaceAll('\\', '/'),
  );
}
