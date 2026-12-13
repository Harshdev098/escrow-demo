import React, { createContext, useEffect, useState, useContext } from "react";
import { openWallet, type Wallet } from "@fedimint/core-web";
import { federationManager } from "../services/Federation";
import type { Role } from "../App";

// ── Context shape ─────────────────────────────────────────────────────────────
interface FederationContextType {
  client: Wallet | null;
  setClient: (wallet: Wallet) => void;
  role: Role;
}

const FedimintManagerContext = createContext<FederationContextType | undefined>(undefined);

// ── Provider ──────────────────────────────────────────────────────────────────
// Takes the role chosen by App.tsx. Each tab has exactly one role.
export const FedimintManagerProvider = ({
  children,
  role,
}: {
  children: React.ReactNode;
  role: Role;
}) => {
  const [client, setClientState] = useState<Wallet | null>(null);

  // Try to rehydrate wallet on mount if this tab already joined before a refresh.
  useEffect(() => {
    const walletId = sessionStorage.getItem("escrow_wallet_id");
    if (!walletId) return;

    openWallet(walletId)
      .then((wallet) => {
        setClientState(wallet);
        federationManager.setClient(wallet);
      })
      .catch((err) => {
        console.warn("Could not reopen wallet on refresh:", err);
        // Stale id — clear so the join form shows up again.
        sessionStorage.removeItem("escrow_wallet_id");
      });
  }, []);

  const setClient = (wallet: Wallet) => {
    setClientState(wallet);
    federationManager.setClient(wallet);
  };

  return (
    <FedimintManagerContext.Provider value={{ client, setClient, role }}>
      {children}
    </FedimintManagerContext.Provider>
  );
};

// ── Hook ──────────────────────────────────────────────────────────────────────
export function useFederationContext(): FederationContextType {
  const ctx = useContext(FedimintManagerContext);
  if (!ctx) throw new Error("useFederationContext must be used inside FedimintManagerProvider");
  return ctx;
}

export default FedimintManagerContext;