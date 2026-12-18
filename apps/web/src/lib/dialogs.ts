/** Opens the one wallet dialog the shell keeps mounted, so it survives the sign-out a wallet switch can cause. */
export type WalletDialogMode = "connect" | "switch";
export const WALLET_DIALOG_EVENT = "rialfi:wallet-dialog";
export function openWalletDialog(mode: WalletDialogMode = "connect") {
  window.dispatchEvent(new CustomEvent<WalletDialogMode>(WALLET_DIALOG_EVENT, { detail: mode }));
}
