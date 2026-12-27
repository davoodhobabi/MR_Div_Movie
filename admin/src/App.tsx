import { ChecksPanel } from './components/ChecksPanel';
import { InboxPanel } from './components/InboxPanel';
import { LoginGate } from './components/LoginGate';
import { PushPanel } from './components/PushPanel';
import { useAppState } from './App.logical';
import { styles } from './App.style';

export function App() {
  const app = useAppState();
  if (!app.ready) return <div style={styles.loading}>در حال بارگذاری…</div>;
  if (!app.authed) return <LoginGate onLoggedIn={app.onLoggedIn} />;
  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <h1 style={styles.title}>پنل ادمین</h1>
        <div style={styles.tabs}>
          <button
            type="button"
            style={{ ...styles.tab, ...(app.tab === 'checks' ? styles.tabActive : {}) }}
            onClick={() => app.setTab('checks')}
          >
            چک سرور
          </button>
          <button
            type="button"
            style={{ ...styles.tab, ...(app.tab === 'inbox' ? styles.tabActive : {}) }}
            onClick={() => app.setTab('inbox')}
          >
            اینباکس
          </button>
          <button
            type="button"
            style={{ ...styles.tab, ...(app.tab === 'push' ? styles.tabActive : {}) }}
            onClick={() => app.setTab('push')}
          >
            نوتیفیکیشن
          </button>
          <button type="button" style={styles.logout} onClick={app.logout}>
            خروج
          </button>
        </div>
      </header>
      {app.tab === 'checks' ? <ChecksPanel /> : app.tab === 'inbox' ? <InboxPanel /> : <PushPanel />}
    </div>
  );
}
