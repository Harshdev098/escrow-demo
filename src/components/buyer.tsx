import { useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import { useBuyer } from "../hooks/useBuyer";
import {
    ROLE_META, RolePanel, JoinCard, FlashMsg, Input, Textarea, Select, Field, Btn, GhostBtn,
    Grid2, Section, MonoCopy, Note, ContractBox, StatusBadge,
    errMsg, parseKeys, variantOf, useFlash, useMyKey, useOpWatcher,
} from "./shared";
import WalletInfo from "./walletInfo";
import EscrowList from "./escrowList";
import DisputePanel from "./disputePanel";

const M = ROLE_META.buyer;

type FallbackKind = "Refund" | "Split" | "SwapArbiter";
type Successor = { arbiterKey: string; feeKeys: string; feeSats: string };
const emptySuccessor = (): Successor => ({ arbiterKey: "", feeKeys: "", feeSats: "" });

export default function Buyer() {
    const { client, join } = useBuyer();
    if (!client) {
        return (
            <RolePanel role="buyer">
                <JoinCard role="buyer" join={join} />
            </RolePanel>
        );
    }
    return <BuyerDashboard wallet={client} />;
}

function BuyerDashboard({ wallet }: { wallet: Wallet }) {
    const { flash, notify, clear } = useFlash();
    const myKey = useMyKey(wallet);
    const watch = useOpWatcher(wallet, notify);

    // Fund wallet
    const [fundSats, setFundSats] = useState("1000");
    const [invoice, setInvoice] = useState("");
    const [funding, setFunding] = useState(false);

    // Create escrow
    const [recipientKey, setRecipientKey] = useState("");
    const [arbiterKey, setArbiterKey] = useState("");
    const [arbiterFeeKeys, setArbiterFeeKeys] = useState("");
    const [amtSats, setAmtSats] = useState("");
    const [feeSats, setFeeSats] = useState("");
    const [timeoutMin, setTimeoutMin] = useState("10");
    const [resolutionMin, setResolutionMin] = useState("10");
    const [fbKind, setFbKind] = useState<FallbackKind>("Refund");
    const [fbFunderBps, setFbFunderBps] = useState("5000");
    const [successors, setSuccessors] = useState<Successor[]>([emptySuccessor()]);
    const [creating, setCreating] = useState(false);
    const [created, setCreated] = useState<{ operationId: string; escrowId: string; status: string } | null>(null);

    // Sign release
    const [releaseId, setReleaseId] = useState("");
    const [releaseContract, setReleaseContract] = useState<object | null>(null);
    const [fetching, setFetching] = useState(false);
    const [signature, setSignature] = useState("");
    const [signing, setSigning] = useState(false);

    // Claim refund (recipient cancelled)
    const [refundId, setRefundId] = useState("");
    const [refundSig, setRefundSig] = useState("");
    const [refunding, setRefunding] = useState(false);
    const [refundOpId, setRefundOpId] = useState("");

    // ── Fund wallet ───────────────────────────────────────────────────────────
    const handleFund = async () => {
        setFunding(true);
        setInvoice("");
        try {
            const result = await wallet.lightning.createInvoice(Number(fundSats) * 1000, "Escrow demo top-up", 15 * 60);
            setInvoice(result.invoice);
            notify("info", "Pay this invoice to fund your wallet");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setFunding(false);
        }
    };

    // ── Create escrow ─────────────────────────────────────────────────────────
    const buildFallback = (amt: number): unknown => {
        if (fbKind === "Refund") return "Refund";
        if (fbKind === "Split") {
            const f = Number(fbFunderBps);
            if (!Number.isInteger(f) || f < 0 || f > 10000) throw new Error("Funder share must be a whole number between 0 and 10000 bps");
            return { Split: { funder_split_bps: f, recipient_split_bps: 10000 - f } };
        }
        if (successors.length === 0) throw new Error("Add at least one successor arbiter");
        return {
            SwapArbiter: {
                successors: successors.map((s, i) => {
                    const keys = parseKeys(s.feeKeys);
                    const fee = Number(s.feeSats || 0);
                    if (!s.arbiterKey.trim()) throw new Error(`Successor ${i + 1}: arbiter key is required`);
                    if (fee >= amt) throw new Error(`Successor ${i + 1}: fee must be smaller than the amount`);
                    if (fee > 0 && keys.length === 0) throw new Error(`Successor ${i + 1}: a fee needs at least one fee key`);
                    return { arbiter_key: s.arbiterKey.trim(), arbiter_fee_key: keys, arbiter_fee: fee * 1000 };
                }),
            },
        };
    };

    const handleCreate = async () => {
        const amt = Number(amtSats);
        const fee = Number(feeSats || 0);
        const feeKeys = parseKeys(arbiterFeeKeys);

        if (!recipientKey.trim() || !arbiterKey.trim() || !(amt > 0)) return notify("err", "Recipient key, arbiter key and amount are required");
        if (fee >= amt) return notify("err", "Arbiter fee must be smaller than the amount");
        if (fee > 0 && feeKeys.length === 0) return notify("err", "A non-zero arbiter fee needs at least one arbiter fee key");
        if (feeKeys.length > 16) return notify("err", "At most 16 fee keys");
        if (Number(resolutionMin) < 10) return notify("err", "Arbiter window must be at least 10 minutes");

        let defaultFallback: any;
        try {
            defaultFallback = buildFallback(amt);
        } catch (e) {
            return notify("err", errMsg(e));
        }

        setCreating(true);
        setCreated(null);
        notify("info", "Submitting contract to federation…");
        try {
            const result = await wallet.escrow.createContract({
                recipientKey: recipientKey.trim(),
                arbiterKey: arbiterKey.trim(),
                arbiterFeeKeys: feeKeys,
                arbiterFee: fee * 1000,
                amountMsats: amt * 1000,
                timeout: { secs: Number(timeoutMin) * 60, nanos: 0 },
                resolutionPeriod: { secs: Number(resolutionMin) * 60, nanos: 0 },
                defaultFallback,
            });

            setCreated({ operationId: result.operation_id, escrowId: result.escrow_id, status: "Creating" });

            const unsubscribe = await wallet.escrow.subscribeEscrowCreation(
                result.operation_id,
                (state) => {
                    const name = variantOf(state);
                    setCreated((prev) => (prev ? { ...prev, status: name } : prev));
                    if (name === "Active") notify("ok", "Escrow is active — share the escrow ID");
                    if (name === "Failed") notify("err", "Escrow creation failed");
                },
                (e) => notify("err", e),
            );
            setTimeout(() => unsubscribe(), 5 * 60 * 1000);
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setCreating(false);
        }
    };

    // ── Sign release ──────────────────────────────────────────────────────────
    const handleFetch = async () => {
        if (!releaseId.trim()) return;
        setFetching(true);
        setReleaseContract(null);
        setSignature("");
        try {
            const c = await wallet.escrow.getContract(releaseId.trim());
            if (!c) return notify("err", "Contract not found on federation");
            setReleaseContract(c);
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setFetching(false);
        }
    };

    const handleSignRelease = async () => {
        setSigning(true);
        try {
            const sig = await wallet.escrow.signResolutionMessage(releaseId.trim(), "Release");
            setSignature(sig);
            notify("ok", "Signed — copy the signature and give it to the Seller");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setSigning(false);
        }
    };

    // ── Claim refund with the recipient's signature ───────────────────────────
    const handleRefund = async () => {
        setRefunding(true);
        try {
            const opId = String(await wallet.escrow.resolveEscrow(refundId.trim(), refundSig.trim()));
            setRefundOpId(opId);
            notify("info", "Refund submitted — waiting for federation…");
            await watch(opId, "Refund");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setRefunding(false);
        }
    };

    const updateSuccessor = (i: number, field: keyof Successor, v: string) =>
        setSuccessors((list) => list.map((s, idx) => (idx === i ? { ...s, [field]: v } : s)));

    return (
        <RolePanel role="buyer">
            {flash && <FlashMsg flash={flash} clear={clear} />}
            <WalletInfo wallet={wallet} accentColor="#60a5fa" accentBg={M.bg} />

            <div className="ed-columns">
                <Section title="Fund Wallet" note="Generate a Lightning invoice to top up your balance before creating an escrow.">
                    <Field label="Amount (sats)">
                        <Input value={fundSats} onChange={setFundSats} placeholder="1000" type="number" />
                    </Field>
                    <Btn onClick={handleFund} loading={funding} color={M.accent}>Generate Invoice</Btn>
                    {invoice && <MonoCopy label="Lightning Invoice — pay this to fund wallet" value={invoice} highlight />}
                </Section>

                <Section
                    span
                    title="Create Escrow Contract"
                    note="Paste the Seller's key and the Arbiter's keys from their panels. You choose every term, so the Seller will check them before doing any work."
                >
                    <Grid2>
                        <Field label="Seller (recipient) Public Key">
                            <Textarea value={recipientKey} onChange={setRecipientKey} placeholder="Paste seller key…" rows={2} />
                        </Field>
                        <Field label="Arbiter Public Key">
                            <Textarea value={arbiterKey} onChange={setArbiterKey} placeholder="Paste arbiter key…" rows={2} />
                        </Field>
                    </Grid2>
                    <Field label="Arbiter Fee Key(s) — separated by space, comma or new line">
                        <Textarea value={arbiterFeeKeys} onChange={setArbiterFeeKeys} placeholder="Paste the arbiter's fee key…" rows={2} />
                    </Field>
                    <Grid2>
                        <Field label="Amount (sats)">
                            <Input value={amtSats} onChange={setAmtSats} placeholder="e.g. 10000" type="number" />
                        </Field>
                        <Field label="Arbiter Fee (sats, taken out of amount)">
                            <Input value={feeSats} onChange={setFeeSats} placeholder="e.g. 100" type="number" />
                        </Field>
                        <Field label="Timeout (min until a party can engage the arbiter)">
                            <Input value={timeoutMin} onChange={setTimeoutMin} placeholder="10" type="number" />
                        </Field>
                        <Field label="Arbiter window (min to rule, at least 10)">
                            <Input value={resolutionMin} onChange={setResolutionMin} placeholder="10" type="number" />
                        </Field>
                    </Grid2>

                    <Field label="If the arbiter stays silent (default fallback)">
                        <Select
                            value={fbKind}
                            onChange={(v) => setFbKind(v as FallbackKind)}
                            options={[
                                { value: "Refund", label: "Refund the funder (full amount)" },
                                { value: "Split", label: "Split between funder and recipient" },
                                { value: "SwapArbiter", label: "Swap to a successor arbiter (up to 3)" },
                            ]}
                        />
                    </Field>

                    {fbKind === "Split" && (
                        <>
                            <Field label="Funder share (basis points, 10000 = 100%)">
                                <Input value={fbFunderBps} onChange={setFbFunderBps} type="number" placeholder="5000" />
                            </Field>
                            <Note>Recipient gets {10000 - (Number(fbFunderBps) || 0)} bps.</Note>
                        </>
                    )}

                    {fbKind === "SwapArbiter" && (
                        <div className="ed-stack">
                            {successors.map((s, i) => (
                                <div key={i} className="ed-sub">
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                        <span style={{ fontSize: 13, fontWeight: 700, color: "#d1d5db" }}>Successor {i + 1}</span>
                                        {successors.length > 1 && (
                                            <GhostBtn onClick={() => setSuccessors((l) => l.filter((_, idx) => idx !== i))}>Remove</GhostBtn>
                                        )}
                                    </div>
                                    <Field label="Arbiter Public Key">
                                        <Input value={s.arbiterKey} onChange={(v) => updateSuccessor(i, "arbiterKey", v)} placeholder="Successor arbiter key…" />
                                    </Field>
                                    <Grid2>
                                        <Field label="Fee Key(s)">
                                            <Input value={s.feeKeys} onChange={(v) => updateSuccessor(i, "feeKeys", v)} placeholder="Fee key(s)…" />
                                        </Field>
                                        <Field label="Fee (sats)">
                                            <Input value={s.feeSats} onChange={(v) => updateSuccessor(i, "feeSats", v)} type="number" placeholder="0" />
                                        </Field>
                                    </Grid2>
                                </div>
                            ))}
                            {successors.length < 3 && (
                                <GhostBtn onClick={() => setSuccessors((l) => [...l, emptySuccessor()])}>+ Add successor</GhostBtn>
                            )}
                            <Note>All keys in the contract must be different. Successors are fixed at creation.</Note>
                        </div>
                    )}

                    <Btn
                        onClick={handleCreate}
                        loading={creating}
                        color={M.accent}
                        disabled={!recipientKey.trim() || !arbiterKey.trim() || !amtSats}
                    >
                        Create Escrow Contract
                    </Btn>

                    {created && (
                        <div style={{ background: "#0d1a2e", border: "1px solid #1d3a6b", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span style={{ fontSize: 12, color: "#60a5fa", fontWeight: 600 }}>Contract</span>
                                <StatusBadge status={created.status} />
                            </div>
                            <MonoCopy label="Escrow ID — share this with the Seller & Arbiter" value={created.escrowId} highlight />
                            <MonoCopy label="Operation ID" value={created.operationId} />
                        </div>
                    )}
                </Section>

                <Section
                    title="Sign Release (Happy Path)"
                    note="After the seller delivers, sign a release so they can claim the funds. Fetch the contract and check the terms first, then sign and hand the signature to the Seller."
                >
                    <Field label="Escrow ID">
                        <div className="ed-row">
                            <div className="ed-grow">
                                <Input value={releaseId} onChange={setReleaseId} placeholder="Paste escrow ID…" />
                            </div>
                            <GhostBtn onClick={handleFetch} disabled={fetching || !releaseId.trim()}>{fetching ? "…" : "Fetch"}</GhostBtn>
                        </div>
                    </Field>
                    {releaseContract && (
                        <>
                            <ContractBox contract={releaseContract} me={myKey} />
                            <Btn onClick={handleSignRelease} loading={signing} color="#2563eb">Sign Release for Seller</Btn>
                        </>
                    )}
                    {signature && <MonoCopy label="Release Signature — copy & give to Seller" value={signature} highlight />}
                    <Note>The signature works until the contract leaves Active. Only give it to the Seller when you are happy.</Note>
                </Section>

                <Section
                    title="Claim Refund (Seller cancelled)"
                    note="If the seller signs a refund, paste it here. You get the full amount back in the same transaction, with no arbiter fee. Only works while the contract is Active."
                >
                    <Field label="Escrow ID">
                        <Input value={refundId} onChange={setRefundId} placeholder="Paste escrow ID…" />
                    </Field>
                    <Field label="Seller Refund Signature">
                        <Textarea value={refundSig} onChange={setRefundSig} placeholder="Paste the seller's refund signature…" rows={3} />
                    </Field>
                    <Btn onClick={handleRefund} loading={refunding} color={M.accent} disabled={!refundId.trim() || !refundSig.trim()}>
                        Submit Refund
                    </Btn>
                    {refundOpId && <MonoCopy label="Operation ID" value={refundOpId} highlight />}
                </Section>

                <DisputePanel wallet={wallet} notify={notify} accent={M.accent} actions={["engage", "ruling", "fallback", "claim"]} />

                <div className="ed-span">
                    <EscrowList wallet={wallet} />
                </div>
            </div>
        </RolePanel>
    );
}
