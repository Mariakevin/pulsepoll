// Preload route/modal chunks on hover/focus (bundle-preload): by the time
// the user clicks, the lazy chunk is usually already fetched. Paths must
// match the React.lazy imports in App.tsx so the bundler dedupes chunks.
const preloaders = {
  dashboard: () => import('../pages/DashboardPage'),
  newPoll: () => import('../pages/CreatePollPage'),
  editPoll: () => import('../pages/EditPollPage'),
  login: () => import('../pages/LoginPage'),
  signup: () => import('../pages/SignupPage'),
  share: () => import('../components/ShareModal'),
} as const;

export type PreloadKey = keyof typeof preloaders;

export function preloadRoute(key: PreloadKey): void {
  void preloaders[key]();
}

/** Spread onto links/buttons: preloads on both hover and keyboard focus. */
export function preloadHandlers(key: PreloadKey) {
  return {
    onMouseEnter: () => preloadRoute(key),
    onFocus: () => preloadRoute(key),
  };
}
