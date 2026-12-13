import { useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import { useArbiter } from "../hooks/useArbiter";
import {
    ROLE_META, RolePanel, JoinCard, FlashMsg, Input, Field, Btn, GhostBtn,
    Section, MonoCopy, Note, ContractBox, OutcomePicker,
    errMsg, sameKey, variantOf, variantData, fmtTime, buildOutcome,
    useFlash, useMyKey,
    type OutcomeKind,
} from "./shared";
import WalletInfo from "./walletInfo";
import EscrowList from "./escrowList";
import DisputePanel from "./disputePanel";

const M = ROLE_META.arbiter;

export default function Arbiter() {
    const { client, join } = useArbiter();
    if (!client) {
        return (
            <RolePanel role="arbiter">
                <JoinCard role="arbiter" join={join} />
            </RolePanel>
        );
    }
    return <ArbiterDashboard wallet={client} />;
}

function ArbiterDashboard({ wallet }: { wallet: Wallet }) {
    const { flash, notify, clear } = useFlash();
    const myKey = useMyKey(wallet);

    const [escrowId, setEscrowId] = useState("");
    const [contract, setContract] = useState<object | null>(null);
    const [loading, setLoading] = useState(false);

    const [kind, setKind] = useState<OutcomeKind>("Release");
    const [bps, setBps] = useState("5000");
    const [signing, setSigning] = useState(false);
    const [signature, setSignature] = useState("");

    const handleFetch = async () => {
        if (!escrowId.trim()) return;
        setLoading(true);
        setContract(null);
        setSignature("");
        try {
            const c = await wallet.escrow.getContract(escrowId.trim());
            if (!c) return notify("err", "Contract not found on federation");
            setContract(c);
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setLoading(false);
        }
    };

    const handleSign = async () => {
        const n = Number(bps);
        if (kind === "Split" && !(Number.isInteger(n) && n >= 0 && n <= 10000)) {
            return notify("err", "Funder share must be a whole number between 0 and 10000");
        }
        setSigning(true);
        try {
            const sig = await wallet.escrow.signResolutionMessage(escrowId.trim(), buildOutcome(kind, n));
            setSignature(sig);
            notify("ok", "Ruling signed — give it to a party, or submit it below");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setSigning(false);
        }
    };

    const c = contract as Record<string, any> | null;
    const status = c ? variantOf(c.status) : "";
    const detail = c ? variantData(c.status) : null;
    const iAmArbiter = !!c && sameKey(c.arbiter_key, myKey);

    return (
        <RolePanel role="arbiter">
            {flash && <FlashMsg flash={flash} clear={clear} />}
            <WalletInfo wallet={wallet} accentColor="#fbbf24" accentBg={M.bg} showFeeKey />

            <div className="ed-columns">
                <Section
                    span
                    title="Rule on a Dispute"
                    note="Fetch the contract, check it is Disputed, pick an outcome and sign. You must rule before the arbiter deadline — otherwise the contract's fallback applies and you earn no fee."
                >
                    <Field label="Escrow ID">
                        <div className="ed-row">
                            <div className="ed-grow">
                                <Input value={escrowId} onChange={setEscrowId} placeholder="Paste escrow ID…" />
                            </div>
                            <GhostBtn onClick={handleFetch} disabled={loading || !escrowId.trim()}>{loading ? "…" : "Fetch"}</GhostBtn>
                        </div>
                    </Field>

                    {c && (
                        <>
                            <ContractBox contract={c} me={myKey} />
                            {!iAmArbiter && (
                                <Note color="#fdba74">
                                    Your escrow key is not the arbiter key in this contract. That can be right if you are a successor arbiter that is now active.
                                </Note>
                            )}
                            {status !== "Disputed" && (
                                <Note color="#fdba74">
                                    Status is {status}. A ruling only counts while the contract is Disputed — a party has to engage the arbiter first.
                                </Note>
                            )}
                            {status === "Disputed" && detail && (
                                <Note color="#86efac">Rule by {fmtTime(detail.resolve_by)}.</Note>
                            )}

                            <OutcomePicker kind={kind} setKind={setKind} bps={bps} setBps={setBps} />
                            <Btn onClick={handleSign} loading={signing} color="#d97706">Sign Ruling</Btn>
                            {signature && <MonoCopy label="Arbiter Signature — copy & give to a party" value={signature} highlight />}
                        </>
                    )}
                </Section>

                <DisputePanel wallet={wallet} notify={notify} accent="#d97706" actions={["ruling", "claim"]} />

                <div className="ed-span">
                    <EscrowList wallet={wallet} />
                </div>
            </div>
        </RolePanel>
    );
}
