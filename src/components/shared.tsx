import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Check } from "lucide-react";
import type { Outcome, Wallet } from "@fedimint/core-web";

// ─── Roles ────────────────────────────────────────────────────────────────────
export type RoleKey = "buyer" | "seller" | "arbiter";

export const ROLE_COLORS = {
    buyer: { border: "#3b82f6", text: "#60a5fa", bg: "#0d1a2e" },
    seller: { border: "#22c55e", text: "#4ade80", bg: "#0a1e12" },
    arbiter: { border: "#f59e0b", text: "#fbbf24", bg: "#1e1505" },
} as const;

// Buyer = funder, Seller = recipient in the module's vocabulary.
export const ROLE_META: Record<
    RoleKey,
    { emoji: string; label: string; escrowRole: string; subtitle: string; accent: string; bg: string }
> = {
    buyer: { emoji: "🔵", label: "Buyer", escrowRole: "funder", subtitle: "Locks funds · signs release · can claim a refund", accent: "#3b82f6", bg: "#0d1a2e" },
    seller: { emoji: "🟢", label: "Seller", escrowRole: "recipient", subtitle: "Verifies contract · claims release · can sign a refund", accent: "#22c55e", bg: "#0a1e12" },
    arbiter: { emoji: "🟡", label: "Arbiter", escrowRole: "arbiter", subtitle: "Rules on disputes · claims fee", accent: "#f59e0b", bg: "#1e1505" },
};

// ─── Types ────────────────────────────────────────────────────────────────────
/** Whatever `createContract` takes, so this file doesn't depend on the SDK's type names. */
export type CreateParams = Parameters<Wallet["escrow"]["createContract"]>[0];

export type OutcomeKind = "Release" | "Refund" | "Split";

/** Split is `{ Split: { funder_split_bps, recipient_split_bps } }`, both sides add up to 10,000. */
export function buildOutcome(kind: OutcomeKind, funderBps: number): Outcome {
    if (kind !== "Split") return kind as Outcome;
    return {
        Split: { funder_split_bps: funderBps, recipient_split_bps: 10000 - funderBps },
    } as unknown as Outcome;
}

export type Flash = { type: "ok" | "err" | "info"; msg: string };
export type Notify = (type: Flash["type"], msg: string) => void;

// ─── Helpers ──────────────────────────────────────────────────────────────────
export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Rust enums come back as "Name" or { Name: data }. This returns the name. */
export function variantOf(v: unknown): string {
    if (typeof v === "string") return v;
    if (v && typeof v === "object") return Object.keys(v)[0] ?? "Unknown";
    return "Unknown";
}
/** The data inside { Name: data }, or null. */
export function variantData(v: unknown): any {
    if (v && typeof v === "object") return (v as Record<string, unknown>)[Object.keys(v)[0]];
    return null;
}

export const keyOf = (r: unknown): string =>
    typeof r === "string" ? r : ((r as any)?.public_key ?? "");

/** Keys are compared x-only (last 64 hex chars), same as the federation does. */
export const sameKey = (a: unknown, b: unknown): boolean => {
    const x = String(a ?? "").toLowerCase();
    const y = String(b ?? "").toLowerCase();
    return x.length >= 64 && y.length >= 64 && x.slice(-64) === y.slice(-64);
};

export const parseKeys = (s: string): string[] =>
    s.split(/[\s,]+/).map((k) => k.trim()).filter(Boolean);

export const shortKey = (k: unknown, n = 10): string => {
    const s = String(k ?? "");
    return s.length > n * 2 + 3 ? `${s.slice(0, n)}…${s.slice(-6)}` : s;
};

export const fmtTime = (secs: unknown): string => {
    const n = Number(secs);
    return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toLocaleString() : "—";
};

function msatsOf(v: unknown): number {
    if (typeof v === "number") return v;
    if (typeof v === "string") return Number(v);
    if (v && typeof v === "object" && "msats" in v) return Number((v as any).msats);
    return 0;
}
export const satsStr = (v: unknown): string => (msatsOf(v) / 1000).toLocaleString() + " sats";

function fallbackText(f: unknown): string {
    const k = variantOf(f);
    const d = variantData(f);
    if (k === "Split" && d) return `Split ${d.funder_split_bps / 100}% funder / ${d.recipient_split_bps / 100}% recipient`;
    if (k === "SwapArbiter" && d) return `Swap arbiter (${d.successors?.length ?? 0} successors)`;
    return k;
}

// ─── Hooks ────────────────────────────────────────────────────────────────────
export function useFlash() {
    const [flash, setFlash] = useState<Flash | null>(null);
    const notify: Notify = (type, msg) => setFlash({ type, msg });
    return { flash, notify, clear: () => setFlash(null) };
}

/** This client's escrow key (the one used as funder / recipient / arbiter). */
export function useMyKey(wallet: Wallet): string {
    const [key, setKey] = useState("");
    useEffect(() => {
        wallet.escrow.getEscrowPubkey().then((r) => setKey(keyOf(r))).catch(() => { });
    }, [wallet]);
    return key;
}

const DONE = new Set(["Released", "Refunded", "Split", "Claimed", "FeeClaimed", "Disputed", "Active"]);

/**
 * Subscribes to an operation (resolve / engage / ruling / fallback, or a claim payout),
 * flashes each state and calls `onState` so the screen can refresh.
 * Subscriptions are closed on unmount or after 5 minutes.
 */
export function useOpWatcher(wallet: Wallet, notify: Notify, onState?: () => void) {
    const unsubs = useRef<Array<() => void>>([]);
    useEffect(
        () => () => {
            unsubs.current.forEach((u) => {
                try { u(); } catch { /* already closed */ }
            });
        },
        [],
    );

    return async (opId: string, label: string, kind: "resolution" | "claim" = "resolution") => {
        const onUpdate = (s: unknown) => {
            const name = variantOf(s);
            notify(name === "Failed" ? "err" : DONE.has(name) ? "ok" : "info", `${label}: ${name}`);
            onState?.();
        };
        const onErr = (e: string) => notify("err", `${label}: ${e}`);
        const unsub =
            kind === "claim"
                ? await wallet.escrow.subscribeClaimPayout(opId, onUpdate, onErr)
                : await wallet.escrow.subscribeEscrowResolution(opId, onUpdate, onErr);
        if (typeof unsub === "function") {
            const close = unsub as () => void;
            unsubs.current.push(close);
            setTimeout(() => { try { close(); } catch { /* ignore */ } }, 5 * 60 * 1000);
        }
    };
}

// ─── Copy button ──────────────────────────────────────────────────────────────
export function CopyBtn({ value }: { value: string }) {
    const [ok, setOk] = useState(false);
    return (
        <button
            onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(value).catch(() => { });
                setOk(true);
                setTimeout(() => setOk(false), 2000);
            }}
            style={{ background: "none", border: "none", padding: "8px", cursor: "pointer", color: ok ? "#4ade80" : "#9ca3af", flexShrink: 0 }}
            title="Copy"
        >
            {ok ? <Check size={14} /> : <Copy size={14} />}
        </button>
    );
}

// ─── Mono copyable line ───────────────────────────────────────────────────────
export function MonoCopy({ label, value, highlight }: { label?: string; value: string; highlight?: boolean }) {
    if (!value) return null;
    return (
        <div style={{ marginTop: 4, minWidth: 0 }}>
            {label && <p style={{ fontSize: 13, color: "#cbd5e1", margin: "0 0 4px", fontWeight: 600 }}>{label}</p>}
            <div
                style={{
                    display: "flex", alignItems: "center", gap: 6,
                    background: highlight ? "#10213d" : "#1e1e1e",
                    border: `1px solid ${highlight ? "#2563eb55" : "#333"}`,
                    borderRadius: 8, padding: "6px 8px 6px 12px",
                }}
            >
                <span
                    style={{ fontFamily: "monospace", fontSize: 11, color: highlight ? "#86efac" : "#aaa", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={value}
                >
                    {value}
                </span>
                <CopyBtn value={value} />
            </div>
        </div>
    );
}

// ─── Layout bits ──────────────────────────────────────────────────────────────
export function SectionHead({ title }: { title: string }) {
    return <p style={{ fontSize: 17, fontWeight: 700, color: "#ffffff", margin: 0 }}>{title}</p>;
}

export function Divider() {
    return <hr style={{ border: "none", borderTop: "1px solid #2f2f2f", margin: "18px 0" }} />;
}

/** Card used for every block of a panel. `span` makes it full width. */
export function Section({ title, note, span, children }: { title: string; note?: ReactNode; span?: boolean; children?: ReactNode }) {
    return (
        <section className={`ed-section${span ? " ed-span" : ""}`}>
            <SectionHead title={title} />
            {note && <Note>{note}</Note>}
            {children}
        </section>
    );
}

export function Grid2({ children }: { children: ReactNode }) {
    return <div className="ed-grid2">{children}</div>;
}

export function Note({ children, color = "rgb(179, 179, 179)" }: { children: ReactNode; color?: string }) {
    return <p style={{ fontSize: 13, color, lineHeight: 1.6, margin: 0 }}>{children}</p>;
}

export function RolePanel({ role, children }: { role: RoleKey; children: ReactNode }) {
    const m = ROLE_META[role];
    return (
        <div className="ed-panel" style={{ borderTop: `3px solid ${m.accent}` }}>
            <div className="ed-panel-head">
                <span className="ed-emoji">{m.emoji}</span>
                <div>
                    <p style={{ margin: 0, fontWeight: 800, fontSize: 22, color: "#fff" }}>
                        {m.label} <span style={{ fontSize: 13, fontWeight: 500, color: "#9ca3af" }}>({m.escrowRole})</span>
                    </p>
                    <p style={{ margin: "4px 0 0", fontSize: 14, color: "#b3b3b3" }}>{m.subtitle}</p>
                </div>
            </div>
            <div className="ed-panel-body">{children}</div>
        </div>
    );
}

// ─── Status badge ─────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
    Active: "#22c55e",
    Released: "#22c55e",
    Claimed: "#22c55e",
    Creating: "#f59e0b",
    Pending: "#f59e0b",
    Disputed: "#f97316",
    Refunded: "#a78bfa",
    Split: "#38bdf8",
    Failed: "#ef4444",
};

export function StatusBadge({ status }: { status: string }) {
    const color = STATUS_COLORS[status] ?? "#6b7280";
    return (
        <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 999, color, background: color + "20", border: `1px solid ${color}55`, letterSpacing: "0.03em", whiteSpace: "nowrap" }}>
            {status}
        </span>
    );
}

// ─── Flash message ────────────────────────────────────────────────────────────
const FLASH: Record<Flash["type"], { bg: string; border: string; text: string }> = {
    ok: { bg: "#0a1a0a", border: "#1a3a1a", text: "#86efac" },
    err: { bg: "#1a0a0a", border: "#3a1a1a", text: "#fca5a5" },
    info: { bg: "#0a0f1a", border: "#1a2a3a", text: "#93c5fd" },
};

export function FlashMsg({ flash, clear }: { flash: Flash; clear: () => void }) {
    const s = FLASH[flash.type];
    return (
        <div
            className="ed-flash"
            style={{ background: s.bg, border: `1px solid ${s.border}`, color: s.text, borderRadius: 10, padding: "12px 14px", fontSize: 14, fontWeight: 500, display: "flex", justifyContent: "space-between", gap: 8 }}
        >
            <span style={{ flex: 1, wordBreak: "break-word" }}>{flash.msg}</span>
            <button onClick={clear} style={{ background: "none", border: "none", color: s.text, padding: "0 4px", fontSize: 18, lineHeight: 1, cursor: "pointer" }}>
                ×
            </button>
        </div>
    );
}

// ─── Form controls ────────────────────────────────────────────────────────────
export function Input({ value, onChange, placeholder, type = "text" }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string }) {
    return <input className="ed-input" type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />;
}

export function Textarea({ value, onChange, placeholder, rows = 3 }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number }) {
    return <textarea className="ed-input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} />;
}

export function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
    return (
        <select className="ed-input" value={value} onChange={(e) => onChange(e.target.value)}>
            {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
            ))}
        </select>
    );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <label style={{ fontSize: 14, fontWeight: 600, color: "#d1d5db" }}>{label}</label>
            {children}
        </div>
    );
}

export function Btn({ onClick, disabled, loading, children, color = "#3f3f46" }: { onClick: () => void; disabled?: boolean; loading?: boolean; children: ReactNode; color?: string }) {
    const off = disabled || loading;
    return (
        <button
            className="ed-btn"
            onClick={onClick}
            disabled={off}
            style={{ background: off ? "#2d2d2d" : color, color: off ? "#777" : "#fff", cursor: off ? "not-allowed" : "pointer" }}
        >
            {loading ? "Working…" : children}
        </button>
    );
}

export function GhostBtn({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
    return (
        <button className="ed-ghost" onClick={onClick} disabled={disabled} style={{ color: disabled ? "#666" : "#d1d5db", cursor: disabled ? "not-allowed" : "pointer" }}>
            {children}
        </button>
    );
}

/** Release / Refund / Split picker. Split shows the funder share in basis points. */
export function OutcomePicker({ kind, setKind, bps, setBps }: { kind: OutcomeKind; setKind: (k: OutcomeKind) => void; bps: string; setBps: (v: string) => void }) {
    const n = Number(bps);
    return (
        <>
            <Field label="Outcome">
                <Select
                    value={kind}
                    onChange={(v) => setKind(v as OutcomeKind)}
                    options={[
                        { value: "Release", label: "Release — recipient gets the amount" },
                        { value: "Refund", label: "Refund — funder gets the amount" },
                        { value: "Split", label: "Split — share between both" },
                    ]}
                />
            </Field>
            {kind === "Split" && (
                <>
                    <Field label="Funder share (basis points, 10000 = 100%)">
                        <Input value={bps} onChange={setBps} type="number" placeholder="5000" />
                    </Field>
                    <Note>Recipient gets {Number.isFinite(n) ? 10000 - n : "—"} bps. The arbiter fee is taken out first.</Note>
                </>
            )}
        </>
    );
}

// ─── Contract view ────────────────────────────────────────────────────────────
export function ContractBox({ contract, me }: { contract: object; me?: string }) {
    const c = contract as Record<string, any>;
    const status = variantOf(c.status);
    const d = variantData(c.status);

    const keyRow = (k: unknown) => shortKey(k) + (me && sameKey(k, me) ? "  ← you" : "");
    const feeKeys: unknown[] = Array.isArray(c.arbiter_fee_key) ? c.arbiter_fee_key : [];

    const rows: [string, ReactNode][] = [
        ["Status", <StatusBadge key="s" status={status} />],
        ["Amount", satsStr(c.amount)],
        ["Arbiter fee", satsStr(c.arbiter_fee)],
        ["Timeout", fmtTime(c.timeout)],
        ["Arbiter window", c.resolution_period != null ? `${Math.round(Number(c.resolution_period) / 60)} min` : "—"],
        ["If arbiter is silent", fallbackText(c.default_fallback)],
        ["Funder", keyRow(c.funder_key)],
        ["Recipient", keyRow(c.recipient_key)],
        ["Arbiter", keyRow(c.arbiter_key)],
        ["Fee keys", feeKeys.length ? feeKeys.map((k) => keyRow(k)).join(", ") : "none"],
    ];
    if (status === "Disputed" && d) {
        rows.push(["Arbiter must rule by", fmtTime(d.resolve_by)], ["Arbiter swaps used", String(d.swaps_used ?? 0)]);
    }
    if (d && typeof d === "object" && d.at) {
        rows.push(["Resolved at", fmtTime(d.at)], ["Resolved by", variantOf(d.by)]);
    }

    return (
        <div style={{ background: "#141414", border: "1px solid #333", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map(([k, v]) => (
                <div key={k} className="ed-kv">
                    <span>{k}</span>
                    <span>{v}</span>
                </div>
            ))}
        </div>
    );
}

// ─── Claim pool view ──────────────────────────────────────────────────────────
function claimEntries(pool: unknown): { key: string; msats: number }[] | null {
    const list = Array.isArray(pool) ? pool : pool && typeof pool === "object" ? Object.values(pool as object).find(Array.isArray) : null;
    if (!Array.isArray(list)) return null;
    return list.map((e: any) =>
        Array.isArray(e)
            ? { key: String(e[0]), msats: msatsOf(e[1]) }
            : { key: String(e?.key ?? e?.pubkey ?? ""), msats: msatsOf(e?.amount ?? e?.msats) },
    );
}

export function ClaimPoolBox({ pool, me }: { pool: unknown; me?: string }) {
    if (!pool) return null;
    const entries = claimEntries(pool);
    return (
        <div style={{ background: "#141414", border: "1px solid #333", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#9ca3af" }}>Unclaimed payouts</span>
            {entries ? (
                entries.map((e, i) => (
                    <div key={i} className="ed-kv">
                        <span>{shortKey(e.key)}{me && sameKey(e.key, me) ? "  ← you" : ""}</span>
                        <span>{(e.msats / 1000).toLocaleString()} sats</span>
                    </div>
                ))
            ) : (
                <pre style={{ margin: 0, fontSize: 11, color: "#bbb", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{JSON.stringify(pool, null, 2)}</pre>
            )}
        </div>
    );
}

// ─── Join card (shared by all three roles) ────────────────────────────────────
export function JoinCard({ role, join }: { role: RoleKey; join: (code: string) => Promise<unknown> }) {
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const { flash, notify, clear } = useFlash();
    const m = ROLE_META[role];

    const go = async () => {
        if (!code.trim()) return;
        setBusy(true);
        try {
            await join(code.trim());
        } catch (e) {
            notify("err", errMsg(e));
            setBusy(false);
        }
    };

    return (
        <div style={{ padding: "24px 0", display: "flex", flexDirection: "column", gap: 14, width: "100%", maxWidth: 700, margin: "0 auto" }}>
            {flash && <FlashMsg flash={flash} clear={clear} />}
            <p style={{ fontSize: 15, color: "#c4c4c4", margin: 0, lineHeight: 1.6, textAlign: "center" }}>
                Paste your federation invite code to connect as {m.label}
            </p>
            <Textarea value={code} onChange={setCode} placeholder="fed11qgqr…" rows={3} />
            <Btn onClick={go} loading={busy} color={m.accent}>Join as {m.label}</Btn>
        </div>
    );
}

// ─── Escrow list row ──────────────────────────────────────────────────────────
export function EscrowRow({ record }: { record: object }) {
    const [open, setOpen] = useState(false);
    const r = record as Record<string, any>;
    const idStr = String(r.escrow_id ?? "");

    return (
        <div onClick={() => setOpen(!open)} style={{ background: "#1b1b1b", border: "1px solid #333", borderRadius: 10, padding: "12px 14px", cursor: "pointer" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span style={{ fontFamily: "monospace", fontSize: 12, color: "#e5e7eb", wordBreak: "break-all", flex: 1, minWidth: 0 }}>{idStr}</span>
                <StatusBadge status={variantOf(r.status)} />
            </div>
            {open && (
                <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }} onClick={(e) => e.stopPropagation()}>
                    <MonoCopy label="Escrow ID" value={idStr} />
                    <ContractBox contract={record} />
                </div>
            )}
        </div>
    );
}
