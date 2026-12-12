/**
 * The plugin host owns both opt-ins. Standard Gemini still uses
 * gvResearchPackEnabled. Enterprise has its own independent plugin state.
 */
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { startResearchPack } from './index';

export function activateResearchPack(scope: PluginScope): void {
  scope.effect(() => startResearchPack(), 'research-pack');
}
