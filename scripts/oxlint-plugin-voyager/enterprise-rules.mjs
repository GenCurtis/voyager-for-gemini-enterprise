import { isProductionFile, relativeFilename } from './baseline.mjs';

const ENTERPRISE_SENDER_OWNER = 'src/pages/background/enterpriseSender.ts';
const COMPOSED_ORDER_OWNER = 'src/core/utils/composedOrder.ts';

function memberName(node) {
  if (node?.type !== 'MemberExpression') return undefined;
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal') return String(node.property.value);
  return undefined;
}

/** Background production modules except the Enterprise sender owner itself. */
export function isEnterpriseSenderTarget(filename) {
  const relative = relativeFilename(filename);
  return (
    isProductionFile(filename) &&
    relative.startsWith('src/pages/background/') &&
    relative !== ENTERPRISE_SENDER_OWNER
  );
}

/**
 * In Chromium, `sender.url` can stay pinned to the initial document across
 * `pushState` navigation. Enterprise background handlers must authorize via
 * `enterpriseSenderPage(sender)` so the live tab selects the session.
 */
export function collectRawEnterpriseSenderUrl(node, sourceCode) {
  if (node.type !== 'MemberExpression') return [];
  if (node.object?.type !== 'Identifier' || node.object.name !== 'sender') return [];
  if (memberName(node) !== 'url') return [];
  if (!/enterprise/i.test(sourceCode.text)) return [];
  return [node];
}

/** Production source modules except the shared composed-order helper itself. */
export function isCompareDocumentPositionTarget(filename) {
  return isProductionFile(filename) && relativeFilename(filename) !== COMPOSED_ORDER_OWNER;
}

/**
 * `compareDocumentPosition` returns `DOCUMENT_POSITION_DISCONNECTED` when two
 * elements live in different open shadow roots, breaking sort antisymmetry and
 * ordering checks on Enterprise pages.
 */
export function collectRawCompareDocumentPosition(node) {
  if (node.type !== 'CallExpression') return [];
  return memberName(node.callee) === 'compareDocumentPosition' ? [node] : [];
}
