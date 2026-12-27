export type ContactFormStatus = 'idle' | 'sending' | 'done' | 'error';

export type ContactFormState = {
  message: string;
  status: ContactFormStatus;
  error: string;
  setMessage: (value: string) => void;
  submit: () => void;
};
