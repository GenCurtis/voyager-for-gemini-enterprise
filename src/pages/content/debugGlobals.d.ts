export {};

declare global {
  interface Window {
    __gvChangelog?: (version?: string) => void;
    __gvFolderActivityCoachmark?: () => void;
    __gvConversationSortCoachmark?: () => void;
    __gvFolderSearchCoachmark?: () => void;
    __gvPromptReorderCoachmark?: () => void;
    __gvSlashPromptCoachmark?: () => void;
    __gvRulerTimelineCoachmark?: () => void;
    __gvUsageCoachmark?: () => void;
  }
}
