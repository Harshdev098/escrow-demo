import { useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import {
    Btn, GhostBtn, Section, Field, Input, Textarea, Note, MonoCopy,
    ContractBox, ClaimPoolBox, OutcomePicker,
    variantOf, variantData, fmtTime, errMsg, buildOutcome, sameKey,
    useOpWatcher, useMyKey,
    type Notify, type OutcomeKind,
} from "./shared";

export type DisputeAction = "engage" | "ruling" | "fallback" | "claim";

interface Props {
    wallet: Wallet;
    notify: Notify;
    /** Which actions this role sees. */
    actions: DisputeAction[];
    accent: string;
}

/**
 * Dispute and payout console. One escrow ID drives every action:
 *   Engage arbiter → Submit ruling → (or) Trigger fallback → Claim payout.
 * Buttons are enabled from the contract status, but the federation has the final say.
 */
export default function DisputePanel({ wallet, notify, actions, accent }: Props) {
    const myKey = useMyKey(wallet);

    const [escrowId, setEscrowId] = useState("");
    const [contract, setContract] = useState<object | null>(null);
    const [pool, setPool] = useState<unknown>(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState("");
    const [lastOp, setLastOp] = useState("");

    const [kind, setKind] = useState<OutcomeKind>("Release");
    const [bps, setBps] = useState("5000");
    const [rulingSig, setRulingSig] = useState("");

    const load = async (silent = false) => {
        const id = escrowId.trim();
        if (!id) return;
        if (!silent) setLoading(true);
        try {
            const c = await wallet.escrow.getContract(id);
            if (!c) {
                setContract(null);
                setPool(null);
                if (!silent) notify("err", "No contract found for that Escrow ID");
                return;
            }
            setContract(c);
            setPool(await wallet.escrow.getClaimPool(id).catch(() => null));
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            if (!silent) setLoading(false);
        }
    };

    const watch = useOpWatcher(wallet, notify, () => void load(true));

    const run = async (
        name: string,
        label: string,
        fn: () => Promise<string>,
        kindOfOp: "resolution" | "claim" = "resolution",
    ) => {
        setBusy(name);
        try {
            const opId = String((await fn()) ?? "");
            setLastOp(opId);
            notify("info", `${label} submitted — waiting for federation…`);
            await watch(opId, label, kindOfOp);
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setBusy("");
        }
    };

    const c = contract as Record<string, any> | null;
    const status = c ? variantOf(c.status) : "";
    const detail = c ? variantData(c.status) : null;
    // "Unknown" = status field not readable; don't block the buttons in that case.
    const allow = (s: string) => !!c && (status === "Unknown" || status === s);
    const timedOut = c ? Date.now() / 1000 >= Number(c.timeout) : false;
    const id = escrowId.trim();

    const submitRuling = () => {
        const n = Number(bps);
        if (kind === "Split" && !(Number.isInteger(n) && n >= 0 && n <= 10000)) {
            notify("err", "Funder share must be a whole number between 0 and 10000");
            return;
        }
        void run("ruling", "Arbiter ruling", () =>
            wallet.escrow.submitArbiterDecision(id, buildOutcome(kind, n), rulingSig.trim()),
        );
    };

    return (
        <>
            <Section
                span
                title="Dispute & Payout Console"
                note="Load an escrow once, then use the actions below. Buttons unlock based on the contract status."
            >
                <div className="ed-row">
                    <div className="ed-grow">
                        <Input value={escrowId} onChange={setEscrowId} placeholder="Paste escrow ID…" />
                    </div>
                    <GhostBtn onClick={() => void load()} disabled={loading || !id}>
                        {loading ? "…" : "Load"}
                    </GhostBtn>
                </div>
                {c && <ContractBox contract={c} me={myKey} />}
                {c && status === "Active" && (
                    <Note color={timedOut ? "#fdba74" : undefined}>
                        {timedOut
                            ? "The timeout has passed (by your clock). Either party can engage the arbiter."
                            : `Timeout is ${fmtTime(c.timeout)}. Before then only the funder's release or the recipient's refund works.`}
                    </Note>
                )}
                {c && status === "Disputed" && detail && (
                    <Note color="#fdba74">
                        Arbiter must rule by {fmtTime(detail.resolve_by)}. After that a party can trigger the fallback.
                    </Note>
                )}
                {lastOp && <MonoCopy label="Last operation ID" value={lastOp} />}
            </Section>

            {actions.includes("engage") && (
                <Section
                    title="Engage Arbiter"
                    note="After the timeout, either party can bring in the arbiter. No funds move. Once engaged, a release or refund signature that is still around stops working."
                >
                    <Btn
                        color={accent}
                        loading={busy === "engage"}
                        disabled={!allow("Active")}
                        onClick={() => void run("engage", "Engage arbiter", () => wallet.escrow.engageArbiter(id))}
                    >
                        Engage Arbiter
                    </Btn>
                </Section>
            )}

            {actions.includes("ruling") && (
                <Section
                    title="Submit Arbiter Ruling"
                    note="Anyone in the contract can submit the arbiter's signed ruling before the arbiter's deadline. It writes a claim pool — nobody is paid until they claim."
                >
                    <OutcomePicker kind={kind} setKind={setKind} bps={bps} setBps={setBps} />
                    <Field label="Arbiter Signature">
                        <Textarea value={rulingSig} onChange={setRulingSig} placeholder="Paste the signature from the Arbiter panel…" rows={3} />
                    </Field>
                    <Btn
                        color={accent}
                        loading={busy === "ruling"}
                        disabled={!allow("Disputed") || !rulingSig.trim()}
                        onClick={submitRuling}
                    >
                        Submit Ruling
                    </Btn>
                </Section>
            )}

            {actions.includes("fallback") && (
                <Section
                    title="Trigger Fallback"
                    note="If the arbiter stayed silent past its deadline, a party can trigger the contract's fallback: refund, split, or the next successor arbiter. Refund and split pay no arbiter fee."
                >
                    {detail && status === "Disputed" && (
                        <Note>
                            Deadline: {fmtTime(detail.resolve_by)} · swaps used: {detail.swaps_used ?? 0}
                        </Note>
                    )}
                    <Btn
                        color={accent}
                        loading={busy === "fallback"}
                        disabled={!allow("Disputed")}
                        onClick={() => void run("fallback", "Fallback", () => wallet.escrow.triggerFallback(id))}
                    >
                        Trigger Fallback
                    </Btn>
                </Section>
            )}

            {actions.includes("claim") && (
                <Section
                    title="Claim Payout"
                    note="After a ruling or fallback, each key claims its own entry from the claim pool, in any order. The arbiter claims the fee with the fee key."
                >
                    {pool ? (
                        <ClaimPoolBox pool={pool} me={myKey} />
                    ) : (
                        <Note>{c ? "Nothing left to claim for this escrow." : "Load an escrow to see its claim pool."}</Note>
                    )}
                    <Btn
                        color={accent}
                        loading={busy === "claim"}
                        disabled={!c || !pool}
                        onClick={() => void run("claim", "Claim payout", () => wallet.escrow.claimPayout(id), "claim")}
                    >
                        Claim Payout
                    </Btn>
                    {c && myKey && !sameKey(c.funder_key, myKey) && !sameKey(c.recipient_key, myKey) && !sameKey(c.arbiter_key, myKey) && (
                        <Note>Your escrow key is not a party in this contract. Fee keys can still claim their share.</Note>
                    )}
                </Section>
            )}
        </>
    );
}
