import { useEffect, useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import { CopyBtn, keyOf } from "./shared";

interface Props {
    wallet: Wallet;
    accentColor: string;
    accentBg: string;
    /** Show the arbiter fee key too (the arbiter needs it to receive fees). */
    showFeeKey?: boolean;
}

function KeyCard({ title, value, hint }: { title: string; value: string; hint: string }) {
    return (
        <div style={{ minWidth: 0 }}>
            <p style={{ fontSize: 15, fontWeight: 600, color: "#e5e5e5", margin: "0 0 8px" }}>{title}</p>
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    background: "#202020",
                    border: "1px solid #333",
                    borderRadius: 10,
                    padding: "6px 8px 6px 14px",
                }}
            >
                <span
                    style={{
                        fontFamily: "monospace",
                        fontSize: 13,
                        color: "#d1d5db",
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                    }}
                    title={value}
                >
                    {value || "Loading public key..."}
                </span>
                {value && <CopyBtn value={value} />}
            </div>
            <p style={{ fontSize: 13, color: "#9ca3af", margin: "8px 0 0", lineHeight: 1.6 }}>{hint}</p>
        </div>
    );
}

export default function WalletInfo({ wallet, accentColor, accentBg, showFeeKey }: Props) {
    const [balance, setBalance] = useState<number>(0);
    const [pubkey, setPubkey] = useState("");
    const [feeKey, setFeeKey] = useState("");

    useEffect(() => {
        wallet.escrow
            .getEscrowPubkey()
            .then((r) => setPubkey(keyOf(r)))
            .catch((err) => console.error("get_client_escrow_pubkey error:", err));

        if (showFeeKey) {
            wallet.escrow
                .getArbiterFeePubkey()
                .then((r) => setFeeKey(keyOf(r)))
                .catch((err) => console.error("get_arbiter_fee_pubkey error:", err));
        }

        let unsubscribe: (() => void) | undefined;
        try {
            unsubscribe = wallet.balance.subscribeBalance((msats: number) => {
                setBalance(msats);
            });
        } catch {
            // fallback if SDK differs
        }

        return () => {
            unsubscribe?.();
        };
    }, [wallet, showFeeKey]);

    const sats = (balance / 1000).toLocaleString();

    return (
        <div className="ed-wallet">
            {/* Balance */}
            <div
                style={{
                    background: accentBg,
                    border: `1px solid ${accentColor}40`,
                    borderRadius: 12,
                    padding: "16px 20px",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
                    alignSelf: "start",
                }}
            >
                <p
                    style={{
                        margin: 0,
                        fontSize: 13,
                        fontWeight: 600,
                        color: accentColor + "cc",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                    }}
                >
                    Wallet Balance
                </p>
                <p
                    style={{
                        margin: "6px 0 0",
                        fontSize: 26,
                        fontWeight: 800,
                        color: accentColor,
                        fontFamily: "monospace",
                        wordBreak: "break-all",
                    }}
                >
                    {sats}
                    <span style={{ fontSize: 16, marginLeft: 6, opacity: 0.9 }}>sats</span>
                </p>
            </div>

            <KeyCard
                title="Your Escrow Public Key"
                value={pubkey}
                hint={
                    showFeeKey
                        ? "Give this to the Buyer as the Arbiter Public Key. It signs your rulings."
                        : "Share this when the other party needs it (Seller → Buyer, Arbiter → Buyer)."
                }
            />

            {showFeeKey && (
                <KeyCard
                    title="Your Arbiter Fee Key"
                    value={feeKey}
                    hint="Give this to the Buyer as the Arbiter Fee Key. It receives your fee. It is a different key from the one above."
                />
            )}
        </div>
    );
}
