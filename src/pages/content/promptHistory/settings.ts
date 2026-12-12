import { LoggerService } from '@/core/services/LoggerService';
import { isExtensionContextInvalidatedError } from '@/core/utils/extensionContext';

const logger = LoggerService.getInstance().createChild('PromptHistory');

export type StorageListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string,
) => void;

/** Reads one boolean sync setting as `=== true`; a failed read counts as off. */
export function loadSyncSwitch(key: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (!chrome.storage?.sync?.get) {
        resolve(false);
        return;
      }
      chrome.storage.sync.get({ [key]: false }, (result) => {
        const error = chrome.runtime?.lastError;
        if (error) {
          logger.warn('Failed to load prompt history settings', { message: error.message });
          resolve(false);
          return;
        }
        resolve(result?.[key] === true);
      });
    } catch (error) {
      if (!isExtensionContextInvalidatedError(error)) {
        logger.warn('Failed to load prompt history settings', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
      resolve(false);
    }
  });
}

export function addStorageListener(listener: StorageListener): void {
  try {
    chrome.storage?.onChanged?.addListener(listener);
  } catch (error) {
    if (!isExtensionContextInvalidatedError(error)) {
      logger.warn('Failed to listen for prompt history settings', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export function removeStorageListener(listener: StorageListener | null): void {
  if (!listener) return;
  try {
    chrome.storage?.onChanged?.removeListener(listener);
  } catch {}
}
