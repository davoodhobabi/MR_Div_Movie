export type LoginGateProps = {
  onLoggedIn: () => void;
};

export type LoginGateState = {
  password: string;
  passwordVisible: boolean;
  error: string;
  busy: boolean;
  setPassword: (value: string) => void;
  togglePasswordVisible: () => void;
  submit: () => void;
};
