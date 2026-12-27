import { usePushPanel } from './PushPanel.logical';
import { styles } from './PushPanel.style';

export function PushPanel() {
  const panel = usePushPanel();
  return (
    <section style={styles.card}>
      <h2 style={styles.title}>ارسال نوتیفیکیشن</h2>
      <p style={styles.hint}>این پیام هم به‌صورت پوش می‌رود و هم داخل اپ با زنگوله دیده می‌شود.</p>
      <p style={styles.meta}>
        {panel.loading ? 'در حال شمارش دستگاه‌ها…' : `دستگاه آماده: ${panel.devices.toLocaleString('fa-IR')}`}
      </p>
      <label style={styles.label} htmlFor="push-title">
        عنوان
      </label>
      <input
        id="push-title"
        value={panel.title}
        onChange={(event) => panel.setTitle(event.target.value)}
        style={styles.input}
        maxLength={80}
      />
      <label style={styles.label} htmlFor="push-body">
        متن
      </label>
      <textarea
        id="push-body"
        value={panel.body}
        onChange={(event) => panel.setBody(event.target.value)}
        style={styles.area}
        maxLength={240}
      />
      {panel.error ? <p style={styles.error}>{panel.error}</p> : null}
      {panel.sent != null ? (
        <p style={styles.ok}>
          ارسال شد: {panel.sent.toLocaleString('fa-IR')} موفق
          {panel.failed ? `، ${panel.failed.toLocaleString('fa-IR')} ناموفق` : ''}
        </p>
      ) : null}
      <button
        type="button"
        onClick={panel.send}
        disabled={panel.sending}
        style={{ ...styles.button, ...(panel.sending ? styles.buttonDisabled : {}) }}
      >
        {panel.sending ? 'در حال ارسال…' : 'ارسال برای همه'}
      </button>
    </section>
  );
}
