/** Enterprise home and conversation routes share the account, region and organization prefix. */
export function enterpriseChatRoute(pathname: string): { scope: string; session?: string } | null {
  const match = /^(\/u\/\d+\/[^/]+\/home\/cid\/[^/]+)(?:\/r\/session\/([^/]+))?\/?$/.exec(pathname);
  return match ? { scope: match[1], session: match[2] } : null;
}
