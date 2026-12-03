// Preferences live on the PDS itself. With the proxy header set, a PDS may
// forward them to the AppView, which answers 501 Not Implemented.
const PDS_LOCAL_METHODS = ['app.bsky.actor.getPreferences', 'app.bsky.actor.putPreferences'];

export function isPdsLocalCall(url: string): boolean {
  const path = url.split('?')[0];
  return PDS_LOCAL_METHODS.some((nsid) => path.endsWith(`/xrpc/${nsid}`));
}
