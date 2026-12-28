import { useLoginGate } from './LoginGate.logical';
import { styles } from './LoginGate.style';
import type { LoginGateProps } from './LoginGate.type';

export function LoginGate(props: LoginGateProps) {
  const gate = useLoginGate(props);
  return (
    <div style={styles.page}>
      <form
        style={styles.card}
        onSubmit={(event) => {
          event.preventDefault();
          gate.submit();
        }}
      >
        <h1 style={styles.title}>ورود ادمین</h1>
        <p style={styles.hint}>برای دیدن چک‌های سرور و پیام کاربران وارد شو.</p>
        <input
          type="text"
          value={gate.username}
          onChange={(event) => gate.setUsername(event.target.value)}
          placeholder="نام کاربری"
          autoCapitalize="none"
          autoCorrect="off"
          style={styles.usernameInput}
        />
        <div style={styles.passwordWrap}>
          <input
            type={gate.passwordVisible ? 'text' : 'password'}
            value={gate.password}
            onChange={(event) => gate.setPassword(event.target.value)}
            placeholder="رمز پنل"
            style={styles.input}
          />
          <button
            type="button"
            onClick={gate.togglePasswordVisible}
            style={styles.passwordToggle}
            aria-label={gate.passwordVisible ? 'پنهان کردن رمز' : 'نمایش رمز'}
          >
            {gate.passwordVisible ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M3 3l18 18M10.6 10.6A2.5 2.5 0 0 0 12 14.5a2.5 2.5 0 0 0 2.4-1.8M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 9.3 3.1 11 7.5a12.3 12.3 0 0 1-3.2 4.4M6.1 6.1A12.4 12.4 0 0 0 1 12.5C2.7 16.9 7 20 12 20c1.6 0 3.1-.3 4.5-.9"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M1 12.5C2.7 8.1 7 5 12 5s9.3 3.1 11 7.5C21.3 16.9 17 20 12 20S2.7 16.9 1 12.5Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="12.5" r="3" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            )}
          </button>
        </div>
        <button type="submit" style={styles.button} disabled={gate.busy}>
          ورود
        </button>
        {gate.error ? <p style={styles.error}>{gate.error}</p> : null}
      </form>
    </div>
  );
}
