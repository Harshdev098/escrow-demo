import { generateMnemonic, getMnemonic, joinFederation, openWallet, type Wallet } from "@fedimint/core-web";

export type Role = "buyer" | "seller" | "arbiter";

class FederationManager {
    private client: Wallet | null = null;

    getClient(): Wallet | null {
        return this.client;
    }

    setClient(wallet: Wallet) {
        this.client = wallet;
        if (typeof window !== "undefined") {
            (window as any).wallet = wallet;
        }
    }
}

export const federationManager = new FederationManager();

const SESSION_WALLET_KEY = "escrow_wallet_id";

export const joinOrGetFederation = async (inviteCode: string): Promise<Wallet> => {
    const walletId = sessionStorage.getItem(SESSION_WALLET_KEY);

    if (walletId) {
        const wallet = await openWallet(walletId);
        (window as any).wallet = wallet;
        return wallet;
    }

    let mnemonic = await getMnemonic()
    if (!mnemonic) {
        await generateMnemonic();
    }
    const result = await joinFederation(inviteCode, false, crypto.randomUUID());

    if (result?.id) {
        sessionStorage.setItem(SESSION_WALLET_KEY, result.id);
    }

    return result;
};
