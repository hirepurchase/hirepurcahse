'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, Printer, Wallet } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/utils';

type Kind = 'AGENT_COMPLETION' | 'CLUSTER_LEADER';
type Stage = 'BEFORE_START' | 'OPEN' | 'CLOSED' | 'APPROVED';
type LineState = 'PAID' | 'IN_PROGRESS' | 'READY' | 'NO_NUMBER' | 'NOT_APPROVED';

interface Report {
  month: string;
  gateway: 'PAYSTACK' | 'HUBTEL';
  balance: number | null;
  sections: Array<{ kind: Kind; label: string; stage: Stage; people: number; total: number; paid: number; inProgress: number; toPay: number; noNumber: number; noNumberPeople: number }>;
  lines: Array<{ kind: Kind; recipientId: string; name: string; role: string; amount: number; state: LineState; payoutNumber: string | null; network: string | null; nameCheck: string | null }>;
  earlier: Array<{ kind: Kind; label: string; month: string; people: number; amount: number }>;
  totals: { total: number; paid: number; inProgress: number; toPay: number; noNumber: number; earlier: number; needed: number; topUp: number | null };
  generatedAt: string;
}

const ghs = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const shiftMonth = (month: string, by: number) => { const [y, m] = month.split('-').map(Number); return ym(new Date(y, m - 1 + by, 1)); };
const monthLabel = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const GATEWAY = { PAYSTACK: 'Paystack', HUBTEL: 'Hubtel' } as const;
const KIND_SHORT: Record<Kind, string> = { AGENT_COMPLETION: 'Completion', CLUSTER_LEADER: 'Cluster leader' };
const PAGE: Record<Kind, string> = { AGENT_COMPLETION: '/admin/agent/completion-commission', CLUSTER_LEADER: '/admin/cluster-scorecard' };

const STAGE: Record<Stage, { text: string; cls: string }> = {
  BEFORE_START: { text: 'Not counted this month', cls: 'bg-slate-100 text-slate-700' },
  OPEN: { text: 'Not closed: figures can still change', cls: 'bg-amber-100 text-amber-800' },
  CLOSED: { text: 'Closed: waiting for approval', cls: 'bg-blue-100 text-blue-800' },
  APPROVED: { text: 'Approved', cls: 'bg-emerald-100 text-emerald-800' },
};
const STATE: Record<LineState, { text: string; cls: string }> = {
  PAID: { text: 'Paid', cls: 'bg-emerald-100 text-emerald-800' },
  IN_PROGRESS: { text: 'Payment in progress', cls: 'bg-blue-100 text-blue-800' },
  READY: { text: 'Ready to send', cls: 'bg-slate-100 text-slate-800' },
  NOT_APPROVED: { text: 'Waiting for approval', cls: 'bg-amber-100 text-amber-800' },
  NO_NUMBER: { text: 'No payout number', cls: 'bg-red-100 text-red-800' },
};

/** How much commission is owed for a month and how much must be in the payout account before sending. */
export default function CommissionFundingPage() {
  const [month, setMonth] = useState(() => shiftMonth(ym(new Date()), -1));
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<{ month: string; text: string } | null>(null);
  const [fee, setFee] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/commission-payouts/funding/${month}`)
      .then(({ data }) => { if (live) { setData(data); setError(null); } })
      .catch((err) => { if (live) setError({ month, text: err?.response?.data?.error || 'Could not load the report' }); });
    return () => { live = false; };
  }, [month]);

  const shown = data?.month === month ? data : null;
  const failed = error?.month === month ? error.text : null;

  const unpaidCount = useMemo(() => {
    if (!shown) return 0;
    return shown.lines.filter((l) => l.state !== 'PAID' && l.state !== 'IN_PROGRESS').length + shown.earlier.reduce((s, e) => s + e.people, 0);
  }, [shown]);
  const feePer = Math.max(0, Number(fee) || 0);
  const fees = Math.round(feePer * unpaidCount * 100) / 100;

  const downloadPdf = async () => {
    if (!shown) return;
    setPdfBusy(true);
    try {
      // Loaded only when asked for, so the page itself stays light.
      const { downloadCommissionFundingPdf } = await import('@/lib/commissionFundingPdf');
      downloadCommissionFundingPdf(shown, { feePerPayment: feePer, payments: unpaidCount });
    } finally {
      setPdfBusy(false);
    }
  };

  const downloadCsv = () => {
    if (!shown) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Month', 'Scheme', 'Name', 'Amount (GHS)', 'Status', 'Payout number', 'Network'],
      ...shown.lines.map((l) => [shown.month, KIND_SHORT[l.kind], l.name, l.amount.toFixed(2), STATE[l.state].text, l.payoutNumber ?? '', l.network ?? '']),
      ...shown.earlier.map((e) => [e.month, KIND_SHORT[e.kind], `${e.people} unpaid from ${monthLabel(e.month)}`, e.amount.toFixed(2), 'Approved, not paid', '', '']),
    ];
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `commission-funding-${shown.month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-5 pb-10">
      <header className="workspace-heading workspace-heading--work flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900 sm:text-2xl">
            <Wallet className="h-6 w-6" aria-hidden="true" /> Commission funding
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            How much agent completion commission and cluster leader pay is owed for a month, and how much to put in the payout account before sending it.
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" disabled={!shown || pdfBusy} onClick={() => void downloadPdf()}>
            {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} PDF
          </Button>
          <Button variant="outline" size="sm" disabled={!shown} onClick={downloadCsv}><Download className="h-4 w-4" /> CSV</Button>
          <Button variant="outline" size="sm" disabled={!shown} onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
        </div>
      </header>

      <div className="operations-panel flex items-center justify-between gap-2 px-3 py-3">
        <button className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 print:hidden" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="text-base font-semibold text-gray-900">{monthLabel(month)}</p>
        <button className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30 print:hidden" onClick={() => setMonth(shiftMonth(month, 1))}
          disabled={month >= ym(new Date())} aria-label="Next month">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {failed && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{failed}</p>}
      {!shown && !failed && <p className="py-10 text-center text-sm text-gray-400">Calculating…</p>}

      {shown && (
        <>
          <section className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-4 sm:p-5">
            <p className="text-sm text-emerald-900">Amount needed in the <strong>{GATEWAY[shown.gateway]}</strong> account to pay everyone still owed</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-800">{ghs(shown.totals.needed + fees)}</p>
            <p className="mt-1 text-xs text-emerald-900">
              {ghs(shown.totals.toPay)} for {monthLabel(shown.month)}
              {shown.totals.earlier > 0 && <> + {ghs(shown.totals.earlier)} still owed from earlier approved months</>}
              {fees > 0 && <> + {ghs(fees)} fees ({unpaidCount} payments × {ghs(feePer)})</>}
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-4 border-t border-emerald-200 pt-3 text-sm">
              <label className="flex items-center gap-2 text-emerald-900 print:hidden">
                Fee per payment (GHS)
                <input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder="0.00"
                  className="h-9 w-24 rounded-md border border-emerald-300 bg-white px-2 text-sm tabular-nums" aria-describedby="fee-note" />
              </label>
              {shown.balance !== null ? (
                <>
                  <p className="text-emerald-900">Paystack balance now: <strong className="tabular-nums">{ghs(shown.balance)}</strong></p>
                  <p className={shown.totals.needed + fees > shown.balance ? 'font-semibold text-red-700' : 'font-semibold text-emerald-800'}>
                    {shown.totals.needed + fees > shown.balance
                      ? <>Top up: <span className="tabular-nums">{ghs(Math.round((shown.totals.needed + fees - shown.balance) * 100) / 100)}</span></>
                      : 'The balance covers it'}
                  </p>
                </>
              ) : (
                <p className="text-emerald-900">
                  {shown.gateway === 'HUBTEL' ? 'Hubtel does not show its balance here: check the disbursement account in the Hubtel dashboard.' : 'The Paystack balance could not be read.'}
                </p>
              )}
            </div>
            <p id="fee-note" className="mt-2 text-xs text-emerald-800">
              Each payment may carry a transfer fee from {GATEWAY[shown.gateway]}. Enter it to include it in the total. People with no payout number are counted in the amount, as they may add one before you send.
            </p>
          </section>

          {shown.sections.some((s) => s.stage === 'OPEN' && s.total > 0) && (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {month >= ym(new Date()) ? 'This month is still running, so these are the figures so far.' : 'Some figures are not closed yet and can still change.'} Close and approve the month to fix the amounts.
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            {shown.sections.map((s) => (
              <section key={s.kind} className="operations-panel space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">{s.label}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE[s.stage].cls}`}>{STAGE[s.stage].text}</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-slate-600">People owed</dt><dd className="text-right tabular-nums">{s.people}</dd>
                  <dt className="text-slate-600">Total for the month</dt><dd className="text-right tabular-nums">{ghs(s.total)}</dd>
                  <dt className="text-slate-600">Already paid</dt><dd className="text-right tabular-nums">{ghs(s.paid)}</dd>
                  {s.inProgress > 0 && <><dt className="text-slate-600">Payment in progress</dt><dd className="text-right tabular-nums">{ghs(s.inProgress)}</dd></>}
                  <dt className="font-semibold text-slate-900">Still to pay</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{ghs(s.toPay)}</dd>
                  {s.noNumber > 0 && <><dt className="text-red-700">of which no payout number ({s.noNumberPeople})</dt><dd className="text-right tabular-nums text-red-700">{ghs(s.noNumber)}</dd></>}
                </dl>
                <Link href={PAGE[s.kind]} className="inline-block text-xs font-medium text-blue-700 hover:underline print:hidden">Open {s.label.toLowerCase()} →</Link>
              </section>
            ))}
          </div>

          {shown.earlier.length > 0 && (
            <section className="operations-panel p-4">
              <h2 className="font-semibold text-slate-900">Still owed from earlier months (approved, not paid)</h2>
              <ul className="mt-2 divide-y text-sm">
                {shown.earlier.map((e) => (
                  <li key={`${e.kind}${e.month}`} className="flex justify-between gap-3 py-1.5">
                    <span>{e.label}, {monthLabel(e.month)} · {e.people} {e.people === 1 ? 'person' : 'people'}</span>
                    <span className="tabular-nums">{ghs(e.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="operations-panel min-w-0 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="px-4 pt-3 text-left font-semibold text-slate-900">Who is owed for {monthLabel(shown.month)}</caption>
              <thead>
                <tr className="border-b text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Scheme</th>
                  <th className="px-4 py-2 font-medium">Payout number</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.lines.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Nobody is owed commission for this month.</td></tr>
                ) : shown.lines.map((l) => (
                  <tr key={`${l.kind}${l.recipientId}`}>
                    <td className="px-4 py-2 text-slate-900">{l.name}</td>
                    <td className="px-4 py-2 text-slate-600">{KIND_SHORT[l.kind]}</td>
                    <td className="px-4 py-2 tabular-nums text-slate-600">{l.payoutNumber ? `${l.payoutNumber}${l.network ? ` · ${l.network}` : ''}` : '—'}</td>
                    <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATE[l.state].cls}`}>{STATE[l.state].text}</span></td>
                    <td className="px-4 py-2 text-right tabular-nums">{ghs(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              {shown.lines.length > 0 && (
                <tfoot>
                  <tr className="border-t font-semibold">
                    <td className="px-4 py-2" colSpan={4}>Total</td>
                    <td className="px-4 py-2 text-right tabular-nums">{ghs(shown.totals.total)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </section>
          <p className="text-xs text-slate-500">Worked out {formatDateTime(shown.generatedAt)}. After sending, the <Link href="/admin/commission-payments" className="font-medium text-blue-700 hover:underline print:hidden">Commission payments</Link> report shows who was paid.</p>
        </>
      )}
    </div>
  );
}
