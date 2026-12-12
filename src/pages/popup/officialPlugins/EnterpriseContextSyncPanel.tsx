import { useEffect, useState } from 'react';

import browser from 'webextension-polyfill';

import { Button } from '@/components/ui/button';

import { BRIDGE_HOST_ORIGINS, requestBridgeAccess } from '../hooks/useBridgeStatus';
import { ContextSyncPanel } from './ContextSyncPanel';
import type { OfficialPanelProps } from './officialPluginPanels';

/** No probes before granting local access. Granting by itself never starts a transfer. */
export function EnterpriseContextSyncPanel(props: OfficialPanelProps & { enterprisePath: string }) {
  const [allowed, setAllowed] = useState(false);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    const permissions = browser.permissions;
    const check = () => {
      void permissions
        .contains({ origins: [...BRIDGE_HOST_ORIGINS] })
        .then(setAllowed, () => setAllowed(false));
    };
    permissions.onAdded?.addListener(check);
    permissions.onRemoved?.addListener(check);
    check();
    return () => {
      permissions.onAdded?.removeListener(check);
      permissions.onRemoved?.removeListener(check);
    };
  }, []);
  if (allowed) return <ContextSyncPanel {...props} />;
  return (
    <div className="mt-2 space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void requestBridgeAccess().then((granted) => {
            setDenied(!granted);
            setAllowed(granted);
          });
        }}
      >
        {props.t('bridgeAllowAccess')} · 127.0.0.1
      </Button>
      {denied && (
        <p role="alert" className="text-destructive text-xs">
          {props.t('pluginPermissionDenied')}
        </p>
      )}
    </div>
  );
}
