import { useFederationContext } from "../context/FederationManager";
import { joinOrGetFederation } from "../services/Federation";

export function useArbiter() {
  const { client, setClient } = useFederationContext();

  const join = async (inviteCode: string) => {
    const wallet = await joinOrGetFederation(inviteCode);
    setClient(wallet);
    (window as any).wallet=wallet
    return wallet;
  };

  return { client, join };
}