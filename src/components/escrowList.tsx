import { useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { EscrowRow } from "./shared";

interface Props {
  wallet: Wallet;
}

export default function EscrowList({ wallet }: Props) {
  const [open, setOpen] = useState(false);
  const [escrows, setEscrows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const list = await wallet.escrow.listEscrows();
      console.log("the escrow list is ", list);
      setEscrows((list as any[]) ?? []);
    } catch (e) {
      console.error("listEscrows error:", e);
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    if (!open) load();
    setOpen(!open);
  };

  return (
    <div
      style={{
        marginTop: 8,
        borderTop: "1px solid #1e1e1e",
        paddingTop: 12,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: "pointer",
          userSelect: "none",
          padding: "6px 4px",
        }}
        onClick={toggle}
      >
        <p
          style={{
            fontSize: 11,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            color: "#d1d5db",
            margin: 0,
          }}
        >
          My Escrows
          {escrows.length > 0 && (
            <span
              style={{
                marginLeft: 6,
                color: "#6b7280",
                fontWeight: 600,
              }}
            >
              ({escrows.length})
            </span>
          )}
        </p>

        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
          }}
        >
          {open && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                load();
              }}
              style={{
                background: "#1f1f1f",
                border: "1px solid #2a2a2a",
                color: "#9ca3af",
                cursor: "pointer",
                padding: "4px 6px",
                borderRadius: 6,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
              title="Refresh"
            >
              <RefreshCw size={12} />
            </button>
          )}

          {open ? (
            <ChevronUp size={16} color="#9ca3af" />
          ) : (
            <ChevronDown size={16} color="#9ca3af" />
          )}
        </div>
      </div>

      {/* Body */}
      {open && (
        <div
          style={{
            marginTop: 10,
            padding: "10px 4px",
          }}
        >
          {loading ? (
            <div
              style={{
                fontSize: 13,
                color: "#6b7280",
                textAlign: "center",
                padding: "18px 0",
              }}
            >
              Loading escrows…
            </div>
          ) : escrows.length === 0 ? (
            <div
              style={{
                fontSize: 13,
                color: "#4b5563",
                textAlign: "center",
                padding: "18px 0",
              }}
            >
              No escrows yet
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                maxHeight: 260,
                overflowY: "auto",
                paddingRight: 4,
              }}
            >
              {escrows.map((e, i) => (
                <EscrowRow
                  key={i}
                  record={e}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}