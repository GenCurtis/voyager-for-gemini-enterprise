/**
 * The wiring tables between builtin plugin manifests (BUILTIN_PLUGINS)
 * and their first-party native handlers. Kept as data so a test can compare
 * their keys against NATIVE_BUILTIN_PLUGIN_IDS — adding a manifest without a
 * handler (or vice versa) fails the suite instead of shipping a dead toggle.
 *
 * Handlers load on first activation. Gemini timestamps attach synchronously to
 * distinguish new messages from history as soon as their scope opens.
 */
import { NATIVE_BUILTIN_PLUGIN_IDS } from '@/features/plugins/builtin';
import { isChatGptProUsageSupported } from '@/features/plugins/builtin/chatgptProUsage/manifest';
import { supportsEnterprisePreventAutoScroll } from '@/features/plugins/builtin/enterprisePreventAutoScrollManifest';
import {
  ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID,
  supportsEnterpriseNotifications,
} from '@/features/plugins/builtin/enterpriseResponseNotification/manifest';
import {
  type NativeHandler,
  registerNativeHandler,
  verifyNativeHandlerBindings,
} from '@/features/plugins/runtime/nativeHandlers';

import { lazyNativeHandler } from './lazyNativeHandler';
import { activateGeminiMessageTimestamps } from './timestamp/pluginHandler';
import type { VisualEffectsRuntime } from './visualEffects';

function createLazyVisualEffectsRuntime(): VisualEffectsRuntime {
  let runtime: VisualEffectsRuntime | undefined;
  let destroyed = false;
  return {
    handler: lazyNativeHandler(async () => {
      const { createVisualEffectsRuntime } = await import('./visualEffects');
      if (destroyed) return {};
      runtime = createVisualEffectsRuntime();
      return runtime.handler;
    }, true),
    destroy() {
      destroyed = true;
      runtime?.destroy();
    },
  };
}

/** Page-owned runtimes may outlive an activation while their particles drain. */
export const NATIVE_HANDLER_FACTORIES = {
  'voyager.visual-effects': createLazyVisualEffectsRuntime,
} as const;

function sidebarHide(mode: 'auto' | 'full') {
  return lazyNativeHandler(() =>
    import('./sidebarAutoHide/pluginHandler').then((m) => ({
      activate: mode === 'auto' ? m.activateGeminiSidebarAutoHide : m.activateGeminiSidebarFullHide,
    })),
  );
}

function researchPack() {
  return lazyNativeHandler(() =>
    import('./researchPack/pluginHandler').then((m) => ({ activate: m.activateResearchPack })),
  );
}

function highlights() {
  return lazyNativeHandler(
    () =>
      import('./highlight/pluginHandler').then((m) => ({
        activate: m.activateGeminiHighlight,
        updateSettings: m.updateGeminiHighlightSettings,
      })),
    true,
  );
}

function inputCollapse() {
  return lazyNativeHandler(
    () =>
      import('./inputCollapse/pluginHandler').then((m) => ({
        activate: m.activateGeminiInputCollapse,
        updateSettings: m.updateGeminiInputCollapseSettings,
      })),
    true,
  );
}

export const NATIVE_HANDLER_BINDINGS: Readonly<Record<string, NativeHandler>> = {
  'voyager.gemini-batch-delete': lazyNativeHandler(() =>
    import('./batchDelete/pluginHandler').then((m) => ({ activate: m.activateGeminiBatchDelete })),
  ),
  'voyager.aistudio-batch-delete': lazyNativeHandler(() =>
    import('./batchDelete/pluginHandler').then((m) => ({
      activate: m.activateAIStudioBatchDelete,
    })),
  ),
  'voyager.gemini-watermark-download': lazyNativeHandler(() =>
    import('./watermarkRemover/pluginHandler').then((m) => ({
      activate: m.activateGeminiWatermarkDownload,
    })),
  ),
  'voyager.gemini-watermark-preview': lazyNativeHandler(() =>
    import('./watermarkRemover/pluginHandler').then((m) => ({
      activate: m.activateGeminiWatermarkPreview,
    })),
  ),
  'voyager.gemini-enterprise-context-sync': lazyNativeHandler(() =>
    import('./contextSync/enterprise').then((m) => ({ activate: m.activateEnterpriseContextSync })),
  ),
  'voyager.gemini-context-sync': lazyNativeHandler(() =>
    import('./contextSync/pluginHandler').then((m) => ({ activate: m.activateGeminiContextSync })),
  ),
  'voyager.gemini-enterprise-watermark-preview': lazyNativeHandler(() =>
    import('./watermarkRemover/enterprise').then((m) => ({
      activate: m.activateEnterprisePreview,
    })),
  ),
  'voyager.gemini-enterprise-watermark-download': lazyNativeHandler(() =>
    import('./watermarkRemover/enterprise').then((m) => ({
      activate: m.activateEnterpriseDownload,
    })),
  ),
  'voyager.gemini-enterprise-gems-sidebar': lazyNativeHandler(
    () => import('./gemsSidebar/enterprise').then((m) => m.createEnterpriseAgents()),
    true,
  ),
  'voyager.gemini-gems-sidebar': lazyNativeHandler(
    () =>
      import('./gemsSidebar/pluginHandler').then((m) => ({
        activate: m.activateGeminiGemsSidebar,
        updateSettings: m.updateGeminiGemsSidebarSettings,
      })),
    true,
  ),
  'voyager.gemini-sidebar-width': lazyNativeHandler(
    () =>
      import('./sidebarWidth/pluginHandler').then((m) => ({
        activate: m.activateGeminiSidebarWidth,
        updateSettings: m.updateGeminiSidebarWidthSettings,
      })),
    true,
  ),
  'voyager.aistudio-sidebar-width': lazyNativeHandler(
    () =>
      import('./aistudioSidebarWidth/pluginHandler').then((m) => ({
        activate: m.activateAIStudioSidebarWidth,
        updateSettings: m.updateAIStudioSidebarWidthSettings,
      })),
    true,
  ),
  'voyager.gemini-sidebar-auto-hide': sidebarHide('auto'),
  'voyager.gemini-enterprise-sidebar-auto-hide': sidebarHide('auto'),
  'voyager.gemini-sidebar-full-hide': sidebarHide('full'),
  'voyager.gemini-enterprise-sidebar-full-hide': sidebarHide('full'),
  'voyager.gemini-timeline': lazyNativeHandler(
    () =>
      import('./timeline/pluginHandler').then((m) => ({
        activate: m.activateGeminiTimeline,
        updateSettings: m.updateGeminiTimelineSettings,
      })),
    true,
  ),
  'voyager.gemini-safari-enter-fix': lazyNativeHandler(() =>
    import('./sendBehavior/pluginHandler').then((m) => ({
      activate: m.activateGeminiSafariEnterFix,
    })),
  ),
  // formula-copy, input-vim, claude-timeline and conversation export invoke primitives
  // through a `native` op in their manifests (see verbs/); they need no binding here.
  'voyager.chatgpt-temporary-handoff': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/chatgptTemporaryHandoff').then((m) => ({
      activate: m.activateChatGptTemporaryHandoff,
    })),
  ),
  'voyager.chatgpt-response-notification': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/chatgptResponseNotification').then((m) => ({
      activate: m.activateChatGptResponseNotification,
    })),
  ),
  ...(supportsEnterpriseNotifications
    ? {
        [ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID]: lazyNativeHandler(() =>
          import('@/features/plugins/builtin/enterpriseResponseNotification').then((m) => ({
            activate: m.activateEnterpriseResponseNotification,
          })),
        ),
      }
    : {}),
  'voyager.chatgpt-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/chatgptLocalBridge').then((m) => ({
      activate: m.activateChatGptLocalBridge,
    })),
  ),
  'voyager.gemini-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/googleAiLocalBridge').then((m) => ({
      activate: m.activateGeminiLocalBridge,
    })),
  ),
  'voyager.flow-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/googleAiLocalBridge').then((m) => ({
      activate: m.activateFlowLocalBridge,
    })),
  ),
  'voyager.flowmusic-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/googleAiLocalBridge').then((m) => ({
      activate: m.activateFlowMusicLocalBridge,
    })),
  ),
  'voyager.aistudio-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/googleAiLocalBridge').then((m) => ({
      activate: m.activateAiStudioLocalBridge,
    })),
  ),
  'voyager.notebooklm-local-bridge': lazyNativeHandler(() =>
    import('@/features/plugins/builtin/googleAiLocalBridge').then((m) => ({
      activate: m.activateNotebookLmLocalBridge,
    })),
  ),
  // Bound only where its manifest is listed, or the binding check reports a stray handler.
  ...(isChatGptProUsageSupported()
    ? {
        'voyager.chatgpt-pro-usage': lazyNativeHandler(() =>
          import('@/features/plugins/builtin/chatgptProUsage').then((m) => ({
            activate: m.activateChatGptProUsage,
          })),
        ),
      }
    : {}),
  // Owned by `sites/featureOwners.ts`: mounted only once the plugin owns Gemini's chat width.
  'voyager.gemini-chat-width': lazyNativeHandler(
    () =>
      import('./chatWidth/pluginHandler').then((m) => ({
        activate: m.activateGeminiChatWidth,
        updateSettings: m.updateGeminiChatWidthSettings,
      })),
    true,
  ),
  'voyager.gemini-markdown-fix': lazyNativeHandler(() =>
    import('./markdownPatcher/pluginHandler').then((m) => ({
      activate: m.activateGeminiMarkdownFix,
    })),
  ),
  'voyager.gemini-enterprise-markdown-fix': lazyNativeHandler(() =>
    import('./markdownPatcher/enterprise').then((m) => ({
      activate: m.activateEnterpriseMarkdownFix,
    })),
  ),
  'voyager.gemini-message-timestamps': { activate: activateGeminiMessageTimestamps },
  'voyager.gemini-canvas-copy': lazyNativeHandler(() =>
    import('./canvasExport/pluginHandler').then((m) => ({
      activate: m.activateGeminiCanvasCopy,
    })),
  ),
  'voyager.gemini-enterprise-deep-research-export': lazyNativeHandler(() =>
    import('./deepResearch/enterpriseMenu').then((m) => ({
      activate: m.activateEnterpriseResearch,
    })),
  ),
  'voyager.gemini-deep-research-export': lazyNativeHandler(() =>
    import('./deepResearch/pluginHandler').then((m) => ({
      activate: m.activateGeminiDeepResearchExport,
    })),
  ),
  'voyager.gemini-edit-input-width': lazyNativeHandler(
    () =>
      import('./editInputWidth/pluginHandler').then((m) => ({
        activate: m.activateGeminiEditInputWidth,
        updateSettings: m.updateGeminiEditInputWidthSettings,
      })),
    true,
  ),
  'voyager.gemini-enterprise-prompt-history': lazyNativeHandler(() =>
    import('./promptHistory/pluginHandler').then((m) => ({
      activate: m.activateEnterprisePromptHistory,
    })),
  ),
  // Owned by `sites/featureOwners.ts`: mounted only once the plugin owns Gemini's prompt history.
  'voyager.gemini-prompt-history': lazyNativeHandler(() =>
    import('./promptHistory/pluginHandler').then((m) => ({
      activate: m.activateGeminiPromptHistory,
    })),
  ),
  // Owned by `sites/featureOwners.ts`: mounted only once the plugin owns Gemini's input collapse.
  'voyager.gemini-input-collapse': inputCollapse(),
  'voyager.gemini-enterprise-input-collapse': inputCollapse(),
  // Owned by `sites/featureOwners.ts`: mounted only once the plugin owns Gemini's research pack.
  'voyager.gemini-research-pack': researchPack(),
  'voyager.gemini-enterprise-research-pack': researchPack(),
  // Owned by `sites/featureOwners.ts`: mounted only once the plugin owns Gemini's default model.
  'voyager.gemini-default-model': lazyNativeHandler(() =>
    import('./defaultModel/pluginHandler').then((m) => ({
      activate: m.activateGeminiDefaultModel,
    })),
  ),
  'voyager.gemini-enterprise-batch-delete': lazyNativeHandler(() =>
    import('./batchDelete/enterprise').then((m) => ({ activate: m.activateEnterpriseBatchDelete })),
  ),
  'voyager.gemini-enterprise-fork': lazyNativeHandler(() =>
    import('./fork/enterpriseFork').then((m) => ({ activate: m.activateEnterpriseFork })),
  ),
  'voyager.gemini-fork': lazyNativeHandler(() =>
    import('./fork/pluginHandler').then((m) => ({ activate: m.activateGeminiFork })),
  ),
  'voyager.gemini-usage-status': lazyNativeHandler(
    () =>
      import('./usageStatus/pluginHandler').then((m) => ({
        activate: m.activateGeminiUsageStatus,
        updateSettings: m.updateGeminiUsageStatusSettings,
      })),
    true,
  ),
  'voyager.gemini-quote-reply': lazyNativeHandler(() =>
    import('./quoteReply/pluginHandler').then((m) => ({ activate: m.activateGeminiQuoteReply })),
  ),
  'voyager.gemini-enterprise-highlight': highlights(),
  'voyager.gemini-highlight': highlights(),
  'voyager.gemini-prevent-auto-scroll': lazyNativeHandler(() =>
    import('./preventAutoScroll/pluginHandler').then((m) => ({
      activate: m.activateGeminiPreventAutoScroll,
    })),
  ),
  ...(supportsEnterprisePreventAutoScroll
    ? {
        'voyager.gemini-enterprise-prevent-auto-scroll': lazyNativeHandler(() =>
          import('./preventAutoScroll/pluginHandler').then((m) => ({
            activate: m.activateEnterprisePreventAutoScroll,
          })),
        ),
      }
    : {}),
  'voyager.gemini-response-notification': lazyNativeHandler(() =>
    import('./responseNotification/pluginHandler').then((m) => ({
      activate: m.activateGeminiResponseNotification,
    })),
  ),
};

/**
 * Register every builtin native handler and verify the two-way manifest ↔
 * handler binding. Must run unconditionally, before `startPluginHost()`.
 */
export function registerBuiltinNativeHandlers(): () => void {
  const pageRuntimes = Object.entries(NATIVE_HANDLER_FACTORIES).map(([id, create]) => {
    const runtime = create();
    registerNativeHandler(id, runtime.handler);
    return runtime;
  });
  for (const [id, handler] of Object.entries(NATIVE_HANDLER_BINDINGS)) {
    registerNativeHandler(id, handler);
  }
  verifyNativeHandlerBindings(NATIVE_BUILTIN_PLUGIN_IDS);
  return () => {
    for (const runtime of pageRuntimes) runtime.destroy();
  };
}
