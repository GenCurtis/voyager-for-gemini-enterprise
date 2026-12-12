export interface DialogNode {
  url: string;
  className: string;
  text: string;
  images?: string[];
  is_ai_likely: boolean;
  is_user_likely: boolean;
  rect: {
    top: number;
    left: number;
    width: number;
  };
}

export interface SyncResponse {
  status: 'success' | 'error';
  data?: unknown;
  message?: string;
}

export interface AdapterConfig {
  user_selector?: string[];
  ai_selector?: string[];
  selectors?: string[];
  aiMarkers?: string[];
  userMarkers?: string[];
}

/** Only the extension popup and its options fallback can request an Enterprise transfer. */
export interface EnterpriseIdeRequest {
  readonly action: 'sync_enterprise_to_ide';
  readonly enterprisePath: string;
  readonly port: number;
}
