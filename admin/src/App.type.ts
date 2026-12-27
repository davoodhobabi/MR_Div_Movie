export type AdminTab = 'checks' | 'inbox' | 'push';

export type AppState = {
  ready: boolean;
  authed: boolean;
  tab: AdminTab;
  setTab: (tab: AdminTab) => void;
  onLoggedIn: () => void;
  logout: () => void;
};
