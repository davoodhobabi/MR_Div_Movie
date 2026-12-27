import { useChecksPanel } from './ChecksPanel.logical';
import { styles } from './ChecksPanel.style';

function formatTime(value: number) {
  return new Date(value).toLocaleString('fa-IR');
}

export function ChecksPanel() {
  const panel = useChecksPanel();
  const latest = panel.latest;
  return (
    <div style={styles.wrap}>
      <div style={styles.toolbar}>
        <button type="button" style={styles.button} onClick={panel.runNow} disabled={panel.busy}>
          {panel.busy ? 'در حال چک…' : 'اجرای چک الان'}
        </button>
        <button type="button" style={styles.ghost} onClick={panel.refresh}>
          تازه‌سازی
        </button>
      </div>
      {panel.error ? <p style={styles.error}>{panel.error}</p> : null}
      <section style={styles.card}>
        {latest ? (
          <>
            <p style={latest.ok ? styles.statusOk : styles.statusFail}>
              {latest.ok ? 'چک سرور اوکی بود' : 'چک سرور اوکی نبود'}
            </p>
            <p style={styles.meta}>
              {formatTime(latest.createdAt)} · {latest.origin}
            </p>
            {latest.results.map((item) => (
              <div key={item.name} style={styles.row}>
                <span style={{ color: item.ok ? '#3DDC97' : '#FF5C7A' }}>
                  {item.ok ? 'اوکی' : 'ناموفق'}
                </span>
                <span>{item.name}</span>
                <span>{item.detail}</span>
              </div>
            ))}
          </>
        ) : (
          <p style={styles.meta}>{panel.loading ? 'در حال بارگذاری…' : 'هنوز چکی ثبت نشده.'}</p>
        )}
      </section>
      <section style={styles.card}>
        <div style={styles.history}>
          {panel.items.map((item) => (
            <div key={item.id} style={styles.historyItem}>
              <span>{item.ok ? 'اوکی' : 'ناموفق'}</span>
              <span>{formatTime(item.createdAt)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
