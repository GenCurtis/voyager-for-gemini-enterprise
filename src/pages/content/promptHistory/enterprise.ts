import { insertIntoComposer, readComposer } from '@/core/services/composer';
import { findEnterpriseComposer } from '@/core/services/composer/enterprise';
import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { watchEnterpriseSendIntent } from '@/features/plugins/sends/enterpriseSendIntent';
import { sendInputsOf } from '@/features/plugins/sends/sendInputs';
import { prepareSendTargets } from '@/features/plugins/sends/sendTargets';

export function watchEnterpriseHistory(
  scope: PluginScope,
  capture: (field: HTMLElement) => void,
): void {
  const site = sendInputsOf(requireBundledSiteAdapter(ENTERPRISE_SITE_ID));
  if (!site) return;
  watchEnterpriseSendIntent(scope, document, prepareSendTargets(site, document), (field) => {
    if (field === findEnterpriseComposer()) capture(field);
  });
}

export function appendEnterpriseHistory(text: string): boolean {
  const field = findEnterpriseComposer();
  return !!field && insertIntoComposer(field, readComposer(field) ? `\n${text}` : text, 'append');
}
