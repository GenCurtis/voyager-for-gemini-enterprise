import { NATIVE_HEALTH_STATUS_MESSAGE } from '@/core/gemini/nativeHealth';
import { enterpriseChatRoute } from '@/core/services/enterpriseChatRoute';
import { CHATGPT_EXPORT_OPEN_MESSAGE } from '@/features/plugins/builtin/chatgptExport/openMessage';
import {
  CREATION_CHECK_MESSAGES,
  type CreationFixRequest,
  parseCreationFixRequest,
} from '@/features/plugins/local/creation/creationChecks';
import {
  CREATE_MODE_MESSAGES,
  type CreateStartRequest,
  parseCreateStartRequest,
} from '@/features/plugins/local/creation/messages';
import { PLUGIN_STATUS_MESSAGE } from '@/features/plugins/runtime/messages';
import { SCRIPTED_RELOAD_PAGE_REQUEST } from '@/features/plugins/scripted/messages';

/** The popup's current top-frame requests. Never accept a destination tab from the panel. */
export const PANEL_TAB_REQUEST_TYPES = [
  NATIVE_HEALTH_STATUS_MESSAGE,
  PLUGIN_STATUS_MESSAGE,
  'gv.folders.getStructureForAI',
  'gv.folders.reload',
  'gv.sync.requestData',
  'gv.account.getContext',
  CHATGPT_EXPORT_OPEN_MESSAGE,
  CREATE_MODE_MESSAGES.pending,
  CREATE_MODE_MESSAGES.model,
  CREATE_MODE_MESSAGES.outline,
  CREATION_CHECK_MESSAGES.check,
  SCRIPTED_RELOAD_PAGE_REQUEST,
] as const;

type PanelTabRequestType = (typeof PANEL_TAB_REQUEST_TYPES)[number];
type PageRequest =
  | { type: PanelTabRequestType }
  | { action: 'sync_to_ide' }
  /** Requests with a payload, each parsed: Create mode's sentence, and a fix for one creation. */
  | CreateStartRequest
  | CreationFixRequest;

export type PanelTabRequest = PageRequest & { readonly enterprisePath?: string };

/** Strip extra fields as well as rejecting unknown requests; no arbitrary tab commands. */
function parsePageRequest(value: unknown): PageRequest | null {
  if (!value || typeof value !== 'object') return null;
  if ('type' in value) {
    if (value.type === CREATE_MODE_MESSAGES.start) return parseCreateStartRequest(value);
    if (value.type === CREATION_CHECK_MESSAGES.fix) return parseCreationFixRequest(value);
    const type = PANEL_TAB_REQUEST_TYPES.find((type) => type === value.type);
    return type ? { type } : null;
  }
  return 'action' in value && value.action === 'sync_to_ide' ? { action: 'sync_to_ide' } : null;
}

/** A tab may switch accounts without changing its document or origin. */
export function parsePanelTabRequest(value: unknown): PanelTabRequest | null {
  const request = parsePageRequest(value);
  if (!request || !('type' in request) || !request.type.startsWith('gv.create.')) return request;
  if (!value || typeof value !== 'object' || !('enterprisePath' in value)) return request;
  const path = value.enterprisePath;
  return typeof path === 'string' && path.length <= 2048 && enterpriseChatRoute(path)
    ? { ...request, enterprisePath: path }
    : null;
}
