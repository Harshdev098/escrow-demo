import { useEffect, useState } from "react";
import { initialize, isInitialized, setLogLevel } from "@fedimint/core-web";
import "./responsive.css";
import { FedimintManagerProvider } from "./context/FederationManager";
import Buyer from "./components/buyer";
import Seller from "./components/seller";
import Arbiter from "./components/arbiter";
import { ROLE_META, type RoleKey } from "./components/shared";

// The federation context imports this type from here, so keep the export.
export type Role = RoleKey;

const FLOWS: { title: string; steps: string[] }[] = [
    {
        title: "Happy path",
        steps: [
            "All tabs join the same federation with the same invite code",
            "Buyer funds wallet → creates escrow (Seller key, Arbiter key + fee key)",
            "Seller verifies the contract terms",
            "Buyer signs release → gives signature to Seller",
            "Seller submits release → receives the full amount",
        ],
    },
    {
        title: "Seller cancels",
        steps: [
            "Seller signs a refund → gives signature to Buyer",
            "Buyer submits refund → gets the full amount back, no fee",
            "Works only while the contract is Active",
        ],
    },
    {
        title: "Dispute (after timeout)",
        steps: [
            "Buyer or Seller engages the arbiter",
            "Arbiter signs a ruling: Release, Refund or Split",
            "Any party submits the ruling → claim pool is written",
            "Each key claims its payout; Arbiter claims the fee",
        ],
    },
    {
        title: "Arbiter stays silent",
        steps: [
            "Wait until the arbiter window has passed",
            "Buyer or Seller triggers the fallback (refund, split or next arbiter)",
            "Claim the payout; no arbiter fee is paid",
        ],
    },
];

export default function App() {
    const [ready, setReady] = useState(false);
    const [error, setError] = useState("");
    const [role, setRole] = useState<Role | null>(() => {
        const stored = sessionStorage.getItem("escrow_role");
        return stored && stored in ROLE_META ? (stored as Role) : null;
    });

    useEffect(() => {
        const init = async () => {
            try {
                if (!isInitialized()) {
                    await initialize();
                    setLogLevel("debug");
                }
                setReady(true);
            } catch (e: any) {
                setError(e.message ?? String(e));
            }
        };
        init();
    }, []);

    const selectRole = (r: Role) => {
        sessionStorage.setItem("escrow_role", r);
        setRole(r);
    };

    const clearRole = () => {
        sessionStorage.removeItem("escrow_role");
        // Also clear this tab's wallet so the next role gets a fresh mnemonic
        sessionStorage.removeItem("escrow_wallet_id");
        setRole(null);
    };

    // ── Error ────────────────────────────────────────────────────────────────
    if (error) {
        return (
            <div style={centeredScreen}>
                <p style={{ color: "#fca5a5", fontWeight: 600, marginBottom: 8 }}>SDK Initialization Failed</p>
                <p style={{ color: "#d1d5db", fontSize: 13 }}>{error}</p>
            </div>
        );
    }

    // ── Loading ──────────────────────────────────────────────────────────────
    if (!ready) {
        return (
            <div style={centeredScreen}>
                <p style={{ color: "#444", fontSize: 16 }}>Initializing Fedimint SDK…</p>
            </div>
        );
    }

    // ── Role selection ───────────────────────────────────────────────────────
    if (!role) {
        return (
            <div className="ed-page">
                <div className="ed-hero">
                    <h1>
                        Fedimint Escrow Demo<span className="ed-badge">Protocol Testbed</span>
                    </h1>
                    <p>
                        Each browser tab is an independent Fedimint client with its own mnemonic and keypair.
                        Open three tabs — one per role — to walk through the escrow workflows.
                    </p>
                    <div className="ed-guide" style={{ textAlign: "left" }}>
                        {FLOWS.map((f) => (
                            <div key={f.title} className="ed-guide-card">
                                <h3>{f.title}</h3>
                                <ol>
                                    {f.steps.map((s, i) => (
                                        <li key={i}>{s}</li>
                                    ))}
                                </ol>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="ed-roles">
                    {(Object.entries(ROLE_META) as [Role, (typeof ROLE_META)[Role]][]).map(([r, meta]) => (
                        <button
                            key={r}
                            className="ed-role-card"
                            onClick={() => selectRole(r)}
                            style={{
                                background: meta.bg,
                                border: `1px solid ${meta.accent}40`,
                                borderTop: `3px solid ${meta.accent}`,
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = meta.accent + "99";
                                e.currentTarget.style.borderTopColor = meta.accent;
                                e.currentTarget.style.boxShadow = `0 0 0 1px ${meta.accent}22`;
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = meta.accent + "40";
                                e.currentTarget.style.borderTopColor = meta.accent;
                                e.currentTarget.style.boxShadow = "none";
                            }}
                        >
                            <span style={{ fontSize: 42 }}>{meta.emoji}</span>
                            <div>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: 20, color: "#ffffff" }}>
                                    {meta.label} <span style={{ fontSize: 13, fontWeight: 500, color: "#9ca3af" }}>({meta.escrowRole})</span>
                                </p>
                                <p style={{ margin: "4px 0 0", fontSize: 14, color: meta.accent + "bb" }}>{meta.subtitle}</p>
                            </div>
                            <span
                                style={{
                                    marginTop: 4,
                                    fontSize: 14,
                                    color: meta.accent,
                                    background: meta.accent + "15",
                                    border: `1px solid ${meta.accent}30`,
                                    borderRadius: 6,
                                    padding: "3px 10px",
                                }}
                            >
                                Open as {meta.label} →
                            </span>
                        </button>
                    ))}
                </div>

                <p style={{ textAlign: "center", fontSize: 14, color: "#555", padding: "0 16px 24px" }}>
                    Each tab keeps its role after refresh · Open a new tab to be a different participant
                </p>
            </div>
        );
    }

    const meta = ROLE_META[role];

    return (
        <FedimintManagerProvider role={role}>
            <div className="ed-page" style={{ alignItems: "stretch" }}>
                <div className="ed-topbar">
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <span style={{ fontSize: 22 }}>{meta.emoji}</span>
                        <span style={{ fontWeight: 700, fontSize: 20, color: "#e8e8e8" }}>Fedimint Escrow Demo</span>
                        <span
                            className="ed-badge"
                            style={{ color: meta.accent, border: `1px solid ${meta.accent}30`, marginLeft: 0 }}
                        >
                            {meta.label}
                        </span>
                    </div>
                    <button
                        onClick={clearRole}
                        style={{
                            background: "transparent",
                            border: "1px solid #2a2a2a",
                            color: "#d1d5db",
                            borderRadius: 6,
                            padding: "8px 12px",
                            fontSize: 14,
                            cursor: "pointer",
                        }}
                    >
                        ← Switch Role
                    </button>
                </div>

                <div className="ed-main">
                    {role === "buyer" && <Buyer />}
                    {role === "seller" && <Seller />}
                    {role === "arbiter" && <Arbiter />}
                </div>
            </div>
        </FedimintManagerProvider>
    );
}

const centeredScreen: React.CSSProperties = {
    minHeight: "100vh",
    background: "#0c0c0c",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "column",
    textAlign: "center",
    maxWidth: 400,
    margin: "0 auto",
    padding: 16,
};
