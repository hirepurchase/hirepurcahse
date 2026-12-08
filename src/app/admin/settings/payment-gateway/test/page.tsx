"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownToLine, ArrowLeft, ArrowUpFromLine, FlaskConical } from "lucide-react";
import api from "@/lib/api";
import { cn, formatDateTime } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import PaystackCollectTest from "@/components/admin/payment-tests/PaystackCollectTest";
import GatewayTest, { STATE_VIEW, TestDetail, TestGateway, TestKind } from "@/components/admin/payment-tests/GatewayTest";

interface Setup {
  paystack: { collect: string | null; payout: string | null; keyMode: string | null };
  hubtel: { collect: string | null; payout: string | null; payoutsSwitchedOn: boolean };
}

/**
 * Payment tests (super admins): small real payments through Paystack or
 * Hubtel, money in (collect, as a customer pays) or out (pay out, as
 * commission is paid). None of them touches a contract, customer or commission.
 */
export default function PaymentTestsPage() {
  return (
    <Suspense fallback={null}>
      <PaymentTests />
    </Suspense>
  );
}

function PaymentTests() {
  const { user } = useAuth();
  const isSuperAdmin = (user as { role?: string } | null)?.role === "SUPER_ADMIN";
  const params = useSearchParams();
  const [kind, setKind] = useState<TestKind>(params.get("tab") === "payout" ? "PAYOUT" : "COLLECT");
  const [gateway, setGateway] = useState<TestGateway>(params.get("gateway") === "HUBTEL" ? "HUBTEL" : "PAYSTACK");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recent, setRecent] = useState<TestDetail[]>([]);
  const [openRef, setOpenRef] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    api.get("/settings/payment-gateway/tests")
      .then(({ data }) => { setSetup(data.setup); setRecent(data.tests); })
      .catch(() => undefined);
  }, []);
  useEffect(() => { if (isSuperAdmin) loadRecent(); }, [isSuperAdmin, loadRecent]);

  if (!isSuperAdmin) {
    return (
      <Card><CardContent className="p-6 text-sm text-slate-600">Only super admins can run payment tests.</CardContent></Card>
    );
  }

  const block = setup ? setup[gateway === "PAYSTACK" ? "paystack" : "hubtel"][kind === "COLLECT" ? "collect" : "payout"] : null;
  const choose = (k: TestKind, g: TestGateway) => { setKind(k); setGateway(g); setOpenRef(null); };

  return (
    <div className="mx-auto min-w-0 max-w-3xl space-y-6">
      <div className="workspace-heading workspace-heading--settings">
        <Link href="/admin/settings/payment-gateway" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Payment gateway
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
          <FlaskConical className="h-6 w-6 text-primary" aria-hidden="true" /> Payment tests
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Send a small real payment through Paystack or Hubtel and watch each step. Collect takes money from a phone, the way customers pay. Pay out sends money to a phone, the way commission is paid. Nothing here is linked to a contract, customer or commission.
        </p>
      </div>

      <div role="tablist" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-lg border bg-white p-1">
        {([["COLLECT", "Collect (money in)", ArrowDownToLine], ["PAYOUT", "Pay out (money out)", ArrowUpFromLine]] as const).map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => choose(k, gateway)}
            className={cn("flex min-h-10 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium", kind === k ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-100")}>
            <Icon className="h-4 w-4" aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div role="radiogroup" aria-label="Gateway" className="flex flex-wrap gap-2">
        {(["PAYSTACK", "HUBTEL"] as const).map((g) => {
          const b = setup ? setup[g === "PAYSTACK" ? "paystack" : "hubtel"][kind === "COLLECT" ? "collect" : "payout"] : null;
          return (
            <button key={g} role="radio" aria-checked={gateway === g} onClick={() => choose(kind, g)}
              className={cn("rounded-lg border px-4 py-2 text-left text-sm", gateway === g ? "border-emerald-500 bg-emerald-50" : "border-slate-200 bg-white hover:bg-slate-50")}>
              <span className="font-semibold text-slate-900">{g === "PAYSTACK" ? "Paystack" : "Hubtel"}</span>
              <span className={cn("ml-2 text-xs", b ? "text-amber-700" : "text-emerald-700")}>{setup ? (b ? "not set up" : "ready") : ""}</span>
            </button>
          );
        })}
      </div>

      {kind === "PAYOUT" && gateway === "HUBTEL" && setup && !setup.hubtel.payout && !setup.hubtel.payoutsSwitchedOn && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          Hubtel commission payouts are still switched off on the server, but you can test Send Money here first. When a test arrives, set HUBTEL_PAYOUTS_ENABLED=true and choose Hubtel under Commission payouts.
        </p>
      )}

      {kind === "COLLECT" && gateway === "PAYSTACK" ? (
        <PaystackCollectTest />
      ) : (
        <GatewayTest key={`${kind}-${gateway}`} kind={kind} gateway={gateway} block={block} openRef={openRef} onChanged={loadRecent} />
      )}

      {recent.length > 0 && !(kind === "COLLECT" && gateway === "PAYSTACK") && (
        <Card>
          <CardContent className="p-5">
            <h2 className="text-base font-semibold text-slate-900">Recent tests</h2>
            <p className="text-xs text-slate-500">Hubtel collections and payouts through either gateway. Paystack collections are listed in their own tab.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">When</th>
                    <th className="py-2 pr-3 font-medium">Test</th>
                    <th className="py-2 pr-3 font-medium">Amount</th>
                    <th className="py-2 pr-3 font-medium">Result</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((t) => (
                    <tr key={t.reference} className="border-b last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3">{formatDateTime(t.at)}<span className="block text-xs text-slate-500">{t.by}</span></td>
                      <td className="py-2 pr-3">{t.kind === "PAYOUT" ? "Pay out" : "Collect"} · {t.gateway === "PAYSTACK" ? "Paystack" : "Hubtel"}<span className="block text-xs text-slate-500">{t.phone}</span></td>
                      <td className="py-2 pr-3 tabular-nums">GHS {Number(t.amount).toFixed(2)}</td>
                      <td className="py-2 pr-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATE_VIEW[t.state]?.cls ?? ""}`}>{STATE_VIEW[t.state]?.text ?? t.state}</span>
                        {t.notified && <span className="block text-xs text-slate-500">notification received</span>}
                      </td>
                      <td className="py-2 text-right">
                        <Button variant="ghost" size="sm" onClick={() => { setKind(t.kind); setGateway(t.gateway); setOpenRef(t.reference); }}>Open</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
