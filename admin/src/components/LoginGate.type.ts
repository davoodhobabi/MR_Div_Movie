export type LoginGateProps = {
  onLoggedIn: () => void;
};

export type LoginGateState = {
  username: string;
  password: string;
  passwordVisible: boolean;
  error: string;
  busy: boolean;
  setUsername: (value: string) => void;
  setPassword: (value: string) => void;
  togglePasswordVisible: () => void;
  submit: () => void;
};
