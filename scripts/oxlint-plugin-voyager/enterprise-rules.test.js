import { afterAll, describe, expect, it } from 'vitest';

import { cleanupFixtures, lintFiles, repositoryFixture } from './testing.mjs';

afterAll(cleanupFixtures);

function findings(source, rule, filename) {
  const target = repositoryFixture(source, filename);
  return lintFiles([target.file], false, target.workspace).diagnostics.filter(
    (entry) => entry.code === `voyager(${rule})`,
  );
}

describe('voyager/no-raw-enterprise-sender-url', () => {
  it('rejects raw sender.url in Enterprise background handlers (ffdaf9b5a^ patterns)', () => {
    // Verbatim shape from ffdaf9b5a^: src/pages/background/forkMessages.ts
    const forkErrors = findings(
      `import { enterprisePage } from '@/core/services/enterpriseChatRoute';
       export function check(sender: chrome.runtime.MessageSender) {
         const session = enterprisePage(sender.tab!.url!);
         return !session?.session || !sender.url || enterprisePage(sender.url)?.scope !== session.scope;
       }`,
      'no-raw-enterprise-sender-url',
      'src/pages/background/forkMessages.ts',
    );
    expect(forkErrors).toHaveLength(2);
    expect(forkErrors[0].severity).toBe('error');
    expect(forkErrors[0].message).toMatch(/enterpriseSenderPage\(sender\)/);

    // Verbatim shape from ffdaf9b5a^: src/pages/background/responseNotifications.ts
    const notifyErrors = findings(
      `import { enterpriseSession } from '@/core/services/enterpriseChatRoute';
       export function siteOf(sender: chrome.runtime.MessageSender) {
         const session = enterpriseSession(sender.url!);
         return session && session.key === enterpriseSession(sender.tab!.url!)?.key ? 'enterprise' : null;
       }`,
      'no-raw-enterprise-sender-url',
      'src/pages/background/responseNotifications.ts',
    );
    expect(notifyErrors).toHaveLength(1);
    expect(notifyErrors[0].message).toMatch(/enterpriseSenderPage\(sender\)/);

    // Optional chaining and computed property access are caught too.
    const computedErrors = findings(
      `export function read(sender: chrome.runtime.MessageSender) {
         return Boolean(enterpriseRoute(sender?.url)) && Boolean(sender['url']);
       }`,
      'no-raw-enterprise-sender-url',
      'src/pages/background/enterpriseNewHandler.ts',
    );
    expect(computedErrors).toHaveLength(2);
  });

  it('allows enterpriseSender.ts, non-Enterprise background files, and enterpriseSenderPage callers', () => {
    expect(
      findings(
        `export function enterpriseSenderPage(sender: chrome.runtime.MessageSender) {
           return sender.url;
         }`,
        'no-raw-enterprise-sender-url',
        'src/pages/background/enterpriseSender.ts',
      ),
    ).toEqual([]);
    expect(
      findings(
        `export function read(sender: chrome.runtime.MessageSender) {
           return sender.url;
         }`,
        'no-raw-enterprise-sender-url',
        'src/pages/background/otherSiteOnly.ts',
      ),
    ).toEqual([]);
    expect(
      findings(
        `import { enterpriseSenderPage } from './enterpriseSender';
         export function check(sender: chrome.runtime.MessageSender) {
           return enterpriseSenderPage(sender)?.session ?? null;
         }`,
        'no-raw-enterprise-sender-url',
        'src/pages/background/enterpriseNewHandler.ts',
      ),
    ).toEqual([]);
  });
});

describe('voyager/no-raw-compare-document-position', () => {
  it('rejects raw compareDocumentPosition (919e4ccfe^ and catalogMountedSnapshots patterns)', () => {
    // Verbatim shape from 919e4ccfe^: src/features/plugins/verbs/answerOutline/index.ts
    const outlineErrors = findings(
      `export function ok(body: Element, bar: Element) {
         return !(body.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING);
       }`,
      'no-raw-compare-document-position',
      'src/features/plugins/verbs/answerOutline/index.ts',
    );
    expect(outlineErrors).toHaveLength(1);
    expect(outlineErrors[0].severity).toBe('error');
    expect(outlineErrors[0].message).toMatch(/compareComposedOrder/);

    // Verbatim shape from catalogMountedSnapshots.ts before fix
    const snapshotErrors = findings(
      `export function sort(elements: HTMLElement[]) {
         return elements.sort((a, b) =>
           a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
         );
       }`,
      'no-raw-compare-document-position',
      'src/pages/content/export/sites/catalogMountedSnapshots.ts',
    );
    expect(snapshotErrors).toHaveLength(1);
    expect(snapshotErrors[0].message).toMatch(/followsInComposedTree/);
  });

  it('allows composedOrder.ts itself and callers of the shared helper', () => {
    expect(
      findings(
        `export function compareComposedOrder(a: Element, b: Element) {
           return a.compareDocumentPosition(b);
         }`,
        'no-raw-compare-document-position',
        'src/core/utils/composedOrder.ts',
      ),
    ).toEqual([]);
    expect(
      findings(
        `import { compareComposedOrder } from '@/core/utils/composedOrder';
         export const sort = (items: HTMLElement[]) => items.sort(compareComposedOrder);`,
        'no-raw-compare-document-position',
        'src/pages/content/export/sites/catalogMountedSnapshots.ts',
      ),
    ).toEqual([]);
  });
});

describe('hygiene rules', () => {
  it('rejects obsolete eslint-disable, @ts-ignore, and @ts-nocheck comments', () => {
    // Verbatim shape from dragPayload.ts:56 before cleanup
    const eslintErrors = findings(
      `// eslint-disable-next-line no-control-regex
       export const clean = (url: string) => url.trim();`,
      'no-legacy-disable-comment',
      'src/pages/content/folder/dragPayload.ts',
    );
    expect(eslintErrors).toHaveLength(1);
    expect(eslintErrors[0].message).toMatch(/oxlint-disable-next-line/);

    const tsIgnoreErrors = findings(
      `// @ts-ignore\nexport const x: number = 'bad';`,
      'no-legacy-disable-comment',
      'src/core/sample.ts',
    );
    expect(tsIgnoreErrors).toHaveLength(1);
  });

  it('requires a `-- <reason>` explanation on oxlint-disable directives', () => {
    // Verbatim shapes from draftUnloadFlush.ts:14 and responseNotifications.ts:52 before cleanup
    const missing = findings(
      `// oxlint-disable-next-line unicorn/no-useless-spread\nexport const a = [1];`,
      'require-disable-reason',
      'src/pages/content/draftSave/draftUnloadFlush.ts',
    );
    expect(missing).toHaveLength(1);
    expect(missing[0].message).toMatch(/-- <why/);

    const withReason = findings(
      `// oxlint-disable-next-line unicorn/no-useless-spread -- snapshot before mutation\nexport const a = [1];`,
      'require-disable-reason',
      'src/pages/content/draftSave/draftUnloadFlush.ts',
    );
    expect(withReason).toEqual([]);
  });

  it('rejects raw localStorage.getItem("gvFolderDebug") outside folderManagerDebug.ts', () => {
    // Verbatim shape from FolderNavigation.ts:41 before cleanup
    const raw = findings(
      `export function debug() { if (localStorage.getItem('gvFolderDebug') === '1') return true; return false; }`,
      'no-raw-folder-debug',
      'src/pages/content/folder/FolderNavigation.ts',
    );
    expect(raw).toHaveLength(1);
    expect(raw[0].message).toMatch(/folderManagerDebug/);

    const owner = findings(
      `export function isEnabled() { return localStorage.getItem('gvFolderDebug') === '1'; }`,
      'no-raw-folder-debug',
      'src/pages/content/folder/folderManagerDebug.ts',
    );
    expect(owner).toEqual([]);
  });
});
