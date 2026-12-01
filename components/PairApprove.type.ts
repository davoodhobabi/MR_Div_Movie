export type PairApproveState = {
  visible: boolean;
  busy: boolean;
  error: string;
  confirm: () => void;
  cancel: () => void;
};
