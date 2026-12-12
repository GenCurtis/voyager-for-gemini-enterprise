import { logger } from '@/core/services/LoggerService';
import {
  DEFAULT_CONTEXT_SYNC_PORT,
  contextSyncPort,
  contextSyncUrl,
} from '@/core/services/contextSyncEndpoint';
import { StorageKeys } from '@/core/types/common';

import { DialogNode, SyncResponse } from '../types';

export class SyncService {
  private static instance: SyncService;

  private constructor() {}

  static getInstance(): SyncService {
    if (!this.instance) {
      this.instance = new SyncService();
    }
    return this.instance;
  }

  async serverPort(): Promise<number> {
    const key = StorageKeys.CONTEXT_SYNC_PORT;
    const result = await chrome.storage.sync.get(key);
    const port =
      result[key] === undefined ? DEFAULT_CONTEXT_SYNC_PORT : contextSyncPort(result[key]);
    if (port === null) throw new Error('Invalid CoBridge port');
    return port;
  }

  async checkServerStatus(): Promise<boolean> {
    try {
      const url = contextSyncUrl(await this.serverPort());
      const response = await chrome.runtime.sendMessage({
        type: 'gv.checkSyncStatus',
        url,
        timeout: 500,
      });
      return response?.ok === true;
    } catch {
      return false;
    }
  }

  async syncToIDE(data: DialogNode[], approvedPort?: number): Promise<SyncResponse> {
    logger.debug('Syncing to the code editor server', { nodes: data.length });
    const url = contextSyncUrl(approvedPort ?? (await this.serverPort()));
    const response = await chrome.runtime.sendMessage({ type: 'gv.syncToIDE', url, data });
    if (!response?.ok) throw new Error(response?.error || 'Code Editor Server not responding.');
    return response.data;
  }
}
