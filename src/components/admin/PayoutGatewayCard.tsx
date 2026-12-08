'use client';

import { useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import api from '@/lib/api';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/useToast';

interface PayoutSettings {
  gateway: 'PAYSTACK' | 'HUBTEL';
  gatewayBlock: string | null;
  paystack: { configured: boolean };
  hubtel: { ready: boolean; reason: string | null };
}

/** Which gateway pays commission into agents' and cluster leaders' wallets. Saved on its own. */
export default function PayoutGatewayCard() {
  const { toast } = useToast();
  const [data, setData] = useState<PayoutSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/commission-payouts/settings').then(({ data }) => setData(data)).catch(() => setData(null));
  }, []);

  const choose = async (gateway: 'PAYSTACK' | 'HUBTEL') => {
    if (!data || gateway === data.gateway) return;
    setSaving(true);
    try {
      const { data: next } = await api.put('/commission-payouts/settings', { gateway });
      setData(next);
      toast({ title: `Commission payouts now go through ${gateway === 'PAYSTACK' ? 'Paystack' : 'Hubtel'}` });
    } catch (err: any) {
      toast({ title: 'Not changed', description: err?.response?.data?.error || 'Please try again.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (!data) return null;
  const options = [
    { key: 'PAYSTACK' as const, label: 'Paystack', note: data.paystack.configured ? 'Pays from your Paystack balance. Switch off "confirm transfers with OTP" in the Paystack dashboard.' : 'No Paystack key on the server.', ok: data.paystack.configured },
    { key: 'HUBTEL' as const, label: 'Hubtel', note: data.hubtel.ready ? 'Pays from the Hubtel disbursement (Send Money) account. Top it up in the Hubtel dashboard.' : data.hubtel.reason ?? 'Not ready.', ok: data.hubtel.ready },
  ];
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><Send className="h-4 w-4" aria-hidden="true" /> Commission payouts</h2>
          <p className="mt-0.5 text-sm text-slate-600">Sends approved agent completion commission and cluster leader pay to each person&apos;s MoMo wallet.</p>
        </div>
        <div role="radiogroup" aria-label="Payout gateway" className="grid gap-2 sm:grid-cols-2">
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={data.gateway === o.key}
              disabled={saving || (!o.ok && data.gateway !== o.key)}
              onClick={() => void choose(o.key)}
              className={`rounded-lg border p-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${data.gateway === o.key ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}
            >
              <span className="font-semibold text-slate-900">{o.label}{data.gateway === o.key && ' · in use'}</span>
              <span className="mt-0.5 block text-xs text-slate-600">{o.note}</span>
            </button>
          ))}
        </div>
        {saving && <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…</p>}
        {data.hubtel.ready && <HubtelTestSend />}
      </CardContent>
    </Card>
  );
}

interface TestResult { reference: string; amount: number; state: string; code: string | null; message: string; transactionId: string | null }

/** Sends GHS 1 through Hubtel to a number the super admin types, to prove Send Money works from the server. */
function HubtelTestSend() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [network, setNetwork] = useState('MTN');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const send = async () => {
    setBusy(true);
    setResult(null);
    try {
      const { data } = await api.post('/commission-payouts/hubtel/test', { phone, network, password });
      setResult(data);
      setPassword('');
    } catch (err: any) {
      toast({ title: 'Test not sent', description: err?.response?.data?.error || 'Please try again.', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Send GHS 1 test via Hubtel</Button>
    );
  }
  const tone = result?.state === 'SUCCESS' || result?.state === 'PENDING' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900';
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <p className="text-sm font-medium text-slate-900">Hubtel test payment (GHS 1)</p>
      <p className="text-xs text-slate-600">Sends GHS 1 from the Hubtel disbursement account to the number below. It is recorded in the audit trail, not as commission.</p>
      <div className="flex flex-wrap gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="MoMo number, e.g. 024xxxxxxx" aria-label="Mobile money number"
          className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm" />
        <select value={network} onChange={(e) => setNetwork(e.target.value)} aria-label="Network" className="min-h-10 rounded-lg border border-slate-200 px-2 text-sm">
          <option value="MTN">MTN</option>
          <option value="TELECEL">Telecel</option>
          <option value="AIRTELTIGO">AirtelTigo</option>
        </select>
        <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Your password" aria-label="Your password" autoComplete="current-password"
          className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm" />
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={busy || !phone.trim() || !password} onClick={() => void send()}>
          {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Send GHS 1
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setResult(null); }}>Close</Button>
      </div>
      {result && (
        <div role="status" className={`rounded-md border p-2 text-xs ${tone}`}>
          <p className="font-semibold">
            {result.state === 'SUCCESS' ? 'Sent.' : result.state === 'PENDING' ? 'Accepted by Hubtel. The money should arrive shortly.' : result.state === 'UNKNOWN' ? 'No answer from Hubtel.' : 'Hubtel refused it.'}
          </p>
          {result.message && <p className="mt-0.5">{result.message}</p>}
          <p className="mt-0.5 text-[11px] opacity-80">Code {result.code ?? '—'} · reference {result.reference}{result.transactionId ? ` · Hubtel ${result.transactionId}` : ''}</p>
        </div>
      )}
    </div>
  );
}
