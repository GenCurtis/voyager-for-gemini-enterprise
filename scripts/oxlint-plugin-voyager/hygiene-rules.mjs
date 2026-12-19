import { isProductionFile, relativeFilename } from './baseline.mjs';

const FOLDER_DEBUG_OWNER = 'src/pages/content/folder/folderManagerDebug.ts';
const LEGACY_DISABLE_RE =
  /^\s*(?:eslint-disable(?:-(?:next-)?line)?\b|@ts-ignore\b|@ts-nocheck\b|biome-ignore\b|(?:istanbul|v8)\s+ignore\b)/;
const OXLINT_DISABLE_RE = /^\s*oxlint-disable(?:-(?:next-)?line)?\b(.*)$/s;
const REASON_RE = /\s--\s+\S/;

function isHygieneTarget(filename) {
  const relative = relativeFilename(filename);
  if (relative.startsWith('scripts/oxlint-plugin-voyager/')) return false;
  return /^(?:src|scripts|packages|bench|docs\/\.vitepress)\/.*\.(?:[cm]?[jt]sx?|mts)$/.test(
    relative,
  );
}

/** Reject obsolete/unsafe disable directives from other tools or TypeScript. */
export const noLegacyDisableCommentRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Remove obsolete eslint-disable, @ts-ignore, @ts-nocheck, biome-ignore, and coverage ignore comments.',
    },
    schema: [],
    messages: {
      legacy:
        'This repository uses Oxlint and TypeScript strict checking. Remove this obsolete/unsafe directive, fix the root cause, or use `oxlint-disable-next-line <rule> -- <reason>` when truly unavoidable.',
    },
  },
  create(context) {
    if (!isHygieneTarget(context.filename.replaceAll('\\', '/'))) return {};
    return {
      'Program:exit'() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (LEGACY_DISABLE_RE.test(comment.value)) {
            context.report({ loc: comment.loc, messageId: 'legacy' });
          }
        }
      },
    };
  },
};

/** Every `oxlint-disable` directive must explain why after `-- `. */
export const requireDisableReasonRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Require a `-- <reason>` explanation on every oxlint-disable comment.' },
    schema: [],
    messages: {
      missing:
        'Add `-- <why this cannot be fixed cleanly>` to the oxlint-disable directive, or remove the suppression.',
    },
  },
  create(context) {
    if (!isHygieneTarget(context.filename.replaceAll('\\', '/'))) return {};
    return {
      'Program:exit'() {
        for (const comment of context.sourceCode.getAllComments()) {
          const match = OXLINT_DISABLE_RE.exec(comment.value);
          if (match && !REASON_RE.test(match[1])) {
            context.report({ loc: comment.loc, messageId: 'missing' });
          }
        }
      },
    };
  },
};

export function isRawFolderDebugTarget(filename) {
  return isProductionFile(filename) && relativeFilename(filename) !== FOLDER_DEBUG_OWNER;
}

function memberName(node) {
  if (node?.type !== 'MemberExpression') return undefined;
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal') return String(node.property.value);
  return undefined;
}

/** Route all `gvFolderDebug` reads through `folderManagerDebug.ts`. */
export function collectRawFolderDebug(node) {
  if (node.type !== 'CallExpression') return [];
  if (memberName(node.callee) !== 'getItem') return [];
  const obj = node.callee.object;
  const isLocalStorage =
    (obj?.type === 'Identifier' && obj.name === 'localStorage') ||
    memberName(obj) === 'localStorage';
  if (!isLocalStorage) return [];
  const arg = node.arguments[0];
  return arg?.type === 'Literal' && arg.value === 'gvFolderDebug' ? [node] : [];
}
