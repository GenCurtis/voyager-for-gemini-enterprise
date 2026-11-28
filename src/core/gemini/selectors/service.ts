/** Gemini's domain names delegate to the shared per-site snapshot owner. */
import {
  getSiteSelectorView,
  initializeSiteSelectors,
  resolveSiteSelectorOperationInView,
  type SiteSelectorInitialization,
  type SiteSelectorLifetime,
} from '../../selectors/service';
import type { GeminiSelectorOperation, GeminiSelectorView, GeminiTurnView } from './types';

export type GeminiSelectorInitialization = SiteSelectorInitialization;
export type GeminiSelectorLifetime = SiteSelectorLifetime;

export function initializeGeminiSelectors(
  input: GeminiSelectorInitialization,
): GeminiSelectorLifetime {
  return initializeSiteSelectors('gemini', input);
}

export function getGeminiSelectorView(): GeminiSelectorView {
  return getSiteSelectorView('gemini') as GeminiSelectorView;
}

export function getGeminiTurnView(): GeminiTurnView {
  return getGeminiSelectorView();
}

export function resolveGeminiSelectorOperationInView<T>(
  view: GeminiSelectorView,
  read: (view: GeminiSelectorView) => T,
  isUsable: (value: T) => boolean,
): GeminiSelectorOperation<T> {
  return resolveSiteSelectorOperationInView(view, read, isUsable);
}

export function resolveGeminiSelectorOperation<T>(
  read: (view: GeminiSelectorView) => T,
  isUsable: (value: T) => boolean,
): GeminiSelectorOperation<T> {
  return resolveSiteSelectorOperationInView(getGeminiSelectorView(), read, isUsable);
}
