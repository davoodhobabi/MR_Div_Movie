import { useEffect, useState } from 'react';
import { fetchPushStats, sendPushBroadcast } from '../lib/api';
import type { PushPanelState } from './PushPanel.type';

export function usePushPanel(): PushPanelState {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [devices, setDevices] = useState(0);
  const [sent, setSent] = useState<number | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void fetchPushStats().then((payload) => {
      setLoading(false);
      if (!payload) {
        setError('وضعیت دستگاه‌ها دریافت نشد');
        return;
      }
      setDevices(payload.devices);
    });
  }, []);

  const send = () => {
    const nextTitle = title.trim();
    const nextBody = body.trim();
    if (nextTitle.length < 2 || nextBody.length < 2) {
      setError('عنوان و متن را کامل بنویس');
      return;
    }
    setSending(true);
    setError('');
    setSent(null);
    setFailed(null);
    void sendPushBroadcast(nextTitle, nextBody).then((payload) => {
      setSending(false);
      if (!payload) {
        setError('ارسال نشد');
        return;
      }
      setDevices(payload.devices);
      setSent(payload.sent);
      setFailed(payload.failed);
    });
  };

  return {
    title,
    body,
    devices,
    sent,
    failed,
    error,
    loading,
    sending,
    setTitle,
    setBody,
    send,
  };
}
