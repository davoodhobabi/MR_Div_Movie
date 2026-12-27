import { useState } from 'react';
import { strings } from '../constants/strings';
import { sendSupportMessage } from '../lib/support/api';
import type { ContactFormState, ContactFormStatus } from './ContactForm.type';

export function useContactForm(): ContactFormState {
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<ContactFormStatus>('idle');
  const [error, setError] = useState('');

  const submit = () => {
    const nextMessage = message.trim();
    if (nextMessage.length < 4) {
      setStatus('error');
      setError(strings.contactNeedMessage);
      return;
    }
    setStatus('sending');
    setError('');
    void sendSupportMessage({ message: nextMessage }).then((ok) => {
      if (ok) {
        setStatus('done');
        setMessage('');
        return;
      }
      setStatus('error');
      setError(strings.contactFailed);
    });
  };

  return {
    message,
    status,
    error,
    setMessage,
    submit,
  };
}
