"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, RefreshCw, Send, TriangleAlert, XCircle } from "lucide-react";
import api from "@/lib/api";
import { formatDateTime } from "@/lib/utils";
import { useToast } from "@/hooks/useToast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type TestKind = "COLLECT" | "PAYOUT";
export type TestGateway = "PAYSTACK" | "HUBTEL";
type TestState = "PENDING" | "SUCCESS" | "FAILED" | "REVERSED" | "OTP" | "UNKNOWN";

interface Step { at: string; source: string; state: TestState; code: string | null; fee: number | null; externalRef: string | null; message: string }
export interface TestDetail {
  reference: string; at: string; by: string | null; kind: TestKind; gateway: TestGateway; amount: number; network: string; phone: string;
  keyMode: string | null; state: TestState; notified: boolean; steps?: Step[]; lastMessage?: string;
}

const NETWORKS = [
  { value: "MTN", label: "MTN MoMo" },
  { value: "VODAFONE", label: "Telecel Cash" },
  { value: "AIRTELTIGO", label: "AirtelTigo Money" },
];
const NAME: Record<TestGateway, string> = { PAYSTACK: "Paystack", HUBTEL: "Hubtel" };
const POLL_MS = 5000;
const POLL_FOR_MS = 10 * 60_000;
const errorText = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

export const STATE_VIEW: Record<TestState, { text: string; cls: string }> = {
  PENDING: { text: "Waiting", cls: "bg-blue-100 text-blue-800" },
  OTP: { text: "Waiting for a code", cls: "bg-blue-100 text-blue-800" },
  UNKNOWN: { text: "No clear answer", cls: "bg-amber-100 text-amber-800" },
  SUCCESS: { text: "Done", cls: "bg-emerald-100 text-emerald-800" },
  FAILED: { text: "Failed", cls: "bg-red-100 text-red-800" },
  REVERSED: { text: "Reversed / refunded", cls: "bg-slate-200 text-slate-800" },
};
const SOURCE: Record<string, string> = { start: "Answer when sent", "status check": "Status check", callback: "Callback from Hubtel", webhook: "Webhook from Paystack" };

function StepIcon({ state }: { state: TestState }) {
  if (state === "SUCCESS") return <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />;
  if (state === "FAILED") return <XCircle className="h-5 w-5 text-red-600" aria-hidden="true" />;
  if (state === "UNKNOWN") return <TriangleAlert className="h-5 w-5 text-amber-600" aria-hidden="true" />;
  return <Clock className="h-5 w-5 text-blue-600" aria-hidden="true" />;
}

/**
 * One test flow: Hubtel collect, or a payout through Paystack or Hubtel.
 * Sends a small real payment tied to nothing, then follows it: the answer
 * when sent, callbacks/webhooks as they arrive, and status checks on demand.
 */
export default function GatewayTest({ kind, gateway, block, openRef, onChanged }: {
  kind: TestKind; gateway: TestGateway; block: string | null; openRef?: string | null; onChanged?: () => void;
}) {
  const { toast } = useToast();
  const [phone, setPhone] = useState("");
  const [network, setNetwork] = useState("MTN");
  const [amount, setAmount] = useState("1.00");
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [detail, setDetail] = useState<TestDetail | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollUntil = useRef(0);

  const poll = useCallback(async (ref: string) => {
    if (timer.current) clearTimeout(timer.current);
    try {
      const { data } = await api.get(`/settings/payment-gateway/tests/${ref}`);
      setDetail(data);
      const final = ["SUCCESS", "FAILED", "REVERSED"].includes(data.state);
      if (!final && Date.now() < pollUntil.current) timer.current = setTimeout(() => void poll(ref), POLL_MS);
    } catch {
      if (Date.now() < pollUntil.current) timer.current = setTimeout(() => void poll(ref), POLL_MS);
    }
  }, []);

  const watch = useCallback((ref: string) => {
    pollUntil.current = Date.now() + POLL_FOR_MS;
    void poll(ref);
  }, [poll]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => { if (openRef) watch(openRef); }, [openRef, watch]);

  const start = async () => {
    setSending(true);
    try {
      const { data } = await api.post("/settings/payment-gateway/tests", { kind, gateway, amount: Number(amount), phone, network, password });
      setPassword("");
      watch(data.reference);
      onChanged?.();
    } catch (err) {
      toast({ title: "Test not sent", description: errorText(err, "Please try again."), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const check = async () => {
    if (!detail) return;
    setChecking(true);
    try {
      const { data } = await api.post(`/settings/payment-gateway/tests/${detail.reference}/check`);
      setDetail(data);
      onChanged?.();
    } catch (err) {
      toast({ title: "Could not check", description: errorText(err, "Please try again."), variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  const payout = kind === "PAYOUT";
  const what = payout ? `Send money to a phone through ${NAME[gateway]}` : `Charge a phone through ${NAME[gateway]}`;
  const shown = detail && detail.kind === kind && detail.gateway === gateway ? detail : null;
  const final = shown && ["SUCCESS", "FAILED", "REVERSED"].includes(shown.state);

  return (
    <div className="min-w-0 space-y-4">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{what}</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {payout
                ? `Sends a small amount from the ${gateway === "PAYSTACK" ? "Paystack balance" : "Hubtel disbursement account"} to the number below, the same way commission is paid. It is not commission and changes no one's pay.`
                : "Sends a payment prompt to the number below, the same way a customer pays. It is not linked to any contract, so nothing is credited. Hubtel test payments are not refunded automatically: keep the amount small."}
            </p>
          </div>
          {block ? (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{block}</p>
          ) : (
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void start(); }}>
              <div className="space-y-1.5">
                <Label htmlFor={`gt-phone-${kind}-${gateway}`}>Mobile Money number</Label>
                <Input id={`gt-phone-${kind}-${gateway}`} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="024xxxxxxx" autoComplete="off" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`gt-net-${kind}-${gateway}`}>Network</Label>
                <select id={`gt-net-${kind}-${gateway}`} value={network} onChange={(e) => setNetwork(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {NETWORKS.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`gt-amt-${kind}-${gateway}`}>Amount (GHS 0.10 to 5.00)</Label>
                <Input id={`gt-amt-${kind}-${gateway}`} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
              </div>
              {payout && (
                <div className="space-y-1.5">
                  <Label htmlFor={`gt-pw-${kind}-${gateway}`}>Your password</Label>
                  <Input id={`gt-pw-${kind}-${gateway}`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                </div>
              )}
              <div className="sm:col-span-2">
                <Button type="submit" disabled={sending || !phone.trim() || (payout && !password)}>
                  {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
                  {payout ? `Send GHS ${Number(amount || 0).toFixed(2)}` : `Charge GHS ${Number(amount || 0).toFixed(2)}`}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {shown && (
        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {payout ? "Payout" : "Charge"} of GHS {Number(shown.amount).toFixed(2)} to {shown.phone}
                </h2>
                <p className="text-xs text-slate-500">Reference {shown.reference} · started {formatDateTime(shown.at)}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATE_VIEW[shown.state].cls}`}>{STATE_VIEW[shown.state].text}</span>
            </div>
            <ol className="divide-y">
              {(shown.steps ?? []).map((s, i) => (
                <li key={i} className="flex gap-3 py-2.5">
                  <span className="mt-0.5 shrink-0"><StepIcon state={s.state} /></span>
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-slate-900">{SOURCE[s.source] ?? s.source} · {STATE_VIEW[s.state]?.text ?? s.state}</p>
                    {s.message && <p className="text-slate-600">{s.message}</p>}
                    <p className="text-xs text-slate-500">
                      {formatDateTime(s.at)}{s.code ? ` · code ${s.code}` : ""}{s.fee != null ? ` · fee GHS ${Number(s.fee).toFixed(2)}` : ""}{s.externalRef ? ` · ${NAME[gateway]} ref ${s.externalRef}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => void check()} disabled={checking}>
                {checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Check status with {NAME[gateway]}
              </Button>
              {!final && <p className="text-xs text-slate-500">This page updates by itself when {gateway === "HUBTEL" ? "Hubtel's callback" : "Paystack's webhook"} arrives.</p>}
            </div>
            {final && shown.state === "SUCCESS" && (
              <p className={`rounded-lg px-3 py-2 text-sm ${shown.notified ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
                {shown.notified
                  ? `Worked end to end: ${NAME[gateway]} confirmed it and its ${gateway === "HUBTEL" ? "callback" : "webhook"} reached the server.`
                  : `${NAME[gateway]} confirmed it, but no ${gateway === "HUBTEL" ? "callback" : "webhook"} has arrived yet. Payments still settle through status checks; check the callback address if this stays the same.`}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
