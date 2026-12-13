import { useState } from "react";
import type { Wallet } from "@fedimint/core-web";
import { useSeller } from "../hooks/useSeller";
import {
    ROLE_META, RolePanel, JoinCard, FlashMsg, Input, Textarea, Field, Btn, GhostBtn,
    Section, MonoCopy, Note, ContractBox,
    errMsg, sameKey, variantOf, useFlash, useMyKey, useOpWatcher,
} from "./shared";
import WalletInfo from "./walletInfo";
import EscrowList from "./escrowList";
import DisputePanel from "./disputePanel";

const M = ROLE_META.seller;

export default function Seller() {
    const { client, join } = useSeller();
    if (!client) {
        return (
            <RolePanel role="seller">
                <JoinCard role="seller" join={join} />
            </RolePanel>
        );
    }
    return <SellerDashboard wallet={client} />;
}

function SellerDashboard({ wallet }: { wallet: Wallet }) {
    const { flash, notify, clear } = useFlash();
    const myKey = useMyKey(wallet);
    const watch = useOpWatcher(wallet, notify);

    // Verify contract
    const [verifyId, setVerifyId] = useState("");
    const [verifyContract, setVerifyContract] = useState<object | null>(null);
    const [verifying, setVerifying] = useState(false);

    // Claim release
    const [releaseId, setReleaseId] = useState("");
    const [buyerSig, setBuyerSig] = useState("");
    const [releasing, setReleasing] = useState(false);
    const [releaseOpId, setReleaseOpId] = useState("");

    // Sign refund (cancel)
    const [cancelId, setCancelId] = useState("");
    const [refundSig, setRefundSig] = useState("");
    const [signing, setSigning] = useState(false);

    const handleVerify = async () => {
        if (!verifyId.trim()) return;
        setVerifying(true);
        setVerifyContract(null);
        try {
            const c = await wallet.escrow.getContract(verifyId.trim());
            if (!c) return notify("err", "No contract found for that Escrow ID");
            setVerifyContract(c);
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setVerifying(false);
        }
    };

    const handleRelease = async () => {
        setReleasing(true);
        try {
            const opId = String(await wallet.escrow.resolveEscrow(releaseId.trim(), buyerSig.trim()));
            setReleaseOpId(opId);
            notify("info", "Release submitted — waiting for federation…");
            await watch(opId, "Release");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setReleasing(false);
        }
    };

    const handleSignRefund = async () => {
        setSigning(true);
        setRefundSig("");
        try {
            const sig = await wallet.escrow.signResolutionMessage(cancelId.trim(), "Refund");
            setRefundSig(sig);
            notify("ok", "Refund signed — give the signature to the Buyer");
        } catch (e) {
            notify("err", errMsg(e));
        } finally {
            setSigning(false);
        }
    };

    const vc = verifyContract as Record<string, any> | null;
    const iAmRecipient = !!vc && sameKey(vc.recipient_key, myKey);
    const vStatus = vc ? variantOf(vc.status) : "";

    return (
        <RolePanel role="seller">
            {flash && <FlashMsg flash={flash} clear={clear} />}
            <WalletInfo wallet={wallet} accentColor="#4ade80" accentBg={M.bg} />

            <div className="ed-columns">
                <Section
                    title="Verify Contract"
                    note="The Buyer gives you an Escrow ID. The Buyer chose every term and the federation can't know what you agreed, so check keys, amount, fee, timeout, arbiter window and fallback before doing any work."
                >
                    <Field label="Escrow ID">
                        <div className="ed-row">
                            <div className="ed-grow">
                                <Input value={verifyId} onChange={setVerifyId} placeholder="Paste escrow ID…" />
                            </div>
                            <GhostBtn onClick={handleVerify} disabled={verifying || !verifyId.trim()}>{verifying ? "…" : "Look Up"}</GhostBtn>
                        </div>
                    </Field>
                    {vc && (
                        <>
                            <ContractBox contract={vc} me={myKey} />
                            {iAmRecipient ? (
                                <Note color="#86efac">
                                    You are the recipient{vStatus === "Active" ? ". Deliver when you are satisfied with the terms." : `, but the contract is ${vStatus}.`}
                                </Note>
                            ) : (
                                <Note color="#fca5a5">This contract names a different recipient key. Don't deliver anything for it.</Note>
                            )}
                        </>
                    )}
                </Section>

                <Section
                    title="Claim Funds (Happy Path)"
                    note="After delivery, the Buyer signs a release. Paste the Escrow ID and their signature — you receive the full amount. Submit it right away: after the timeout the Buyer can bring in the arbiter and the signature stops working."
                >
                    <Field label="Escrow ID">
                        <Input value={releaseId} onChange={setReleaseId} placeholder="Paste escrow ID…" />
                    </Field>
                    <Field label="Buyer Release Signature">
                        <Textarea value={buyerSig} onChange={setBuyerSig} placeholder="Paste buyer's signature from the Buyer panel…" rows={3} />
                    </Field>
                    <Btn onClick={handleRelease} loading={releasing} color="#16a34a" disabled={!releaseId.trim() || !buyerSig.trim()}>
                        Submit Release → Receive Funds
                    </Btn>
                    {releaseOpId && <MonoCopy label="Operation ID" value={releaseOpId} highlight />}
                </Section>

                <Section
                    title="Cancel Deal (Sign Refund)"
                    note="If you can't deliver, sign a refund and give it to the Buyer. They get the full amount back with no arbiter fee. Only sign this when you really want to cancel — it works until the contract leaves Active."
                >
                    <Field label="Escrow ID">
                        <Input value={cancelId} onChange={setCancelId} placeholder="Paste escrow ID…" />
                    </Field>
                    <Btn onClick={handleSignRefund} loading={signing} color="#b45309" disabled={!cancelId.trim()}>
                        Sign Refund for Buyer
                    </Btn>
                    {refundSig && <MonoCopy label="Refund Signature — copy & give to Buyer" value={refundSig} highlight />}
                </Section>

                <DisputePanel wallet={wallet} notify={notify} accent="#16a34a" actions={["engage", "ruling", "fallback", "claim"]} />

                <div className="ed-span">
                    <EscrowList wallet={wallet} />
                </div>
            </div>
        </RolePanel>
    );
}
