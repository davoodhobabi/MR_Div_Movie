import { useInboxPanel } from './InboxPanel.logical';
import { styles } from './InboxPanel.style';

function formatTime(value: number) {
  return new Date(value).toLocaleString('fa-IR');
}

export function InboxPanel() {
  const panel = useInboxPanel();
  return (
    <div style={styles.wrap}>
      <section style={styles.card}>
        <div style={styles.toolbar}>
          <strong>خوانده‌نشده: {panel.unread}</strong>
          <label>
            <input
              type="checkbox"
              checked={panel.unreadOnly}
              onChange={(event) => panel.setUnreadOnly(event.target.checked)}
            />{' '}
            فقط خوانده‌نشده
          </label>
        </div>
        {panel.error ? <p style={styles.error}>{panel.error}</p> : null}
        {panel.loading ? <p style={styles.empty}>در حال بارگذاری…</p> : null}
        {!panel.loading && panel.items.length === 0 ? <p style={styles.empty}>پیامی نیست.</p> : null}
        {panel.items.map((item) => (
          <button
            key={item.id}
            type="button"
            style={{ ...styles.item, ...(item.readAt ? {} : styles.unread) }}
            onClick={() => panel.openItem(item.id)}
          >
            <div>
              #{item.id} · {item.name || item.contact || 'کاربر'}
            </div>
            <div style={styles.meta}>{item.body.slice(0, 80)}</div>
          </button>
        ))}
      </section>
      <section style={styles.card}>
        {panel.selected ? (
          <>
            <h2>
              #{panel.selected.id} · {panel.selected.name || panel.selected.contact || 'کاربر'}
            </h2>
            <p style={styles.meta}>
              {panel.selected.contact || 'ایمیل حساب'} · {formatTime(panel.selected.createdAt)}
            </p>
            <p style={styles.body}>{panel.selected.body}</p>
          </>
        ) : (
          <p style={styles.empty}>یک پیام را انتخاب کن.</p>
        )}
      </section>
    </div>
  );
}
