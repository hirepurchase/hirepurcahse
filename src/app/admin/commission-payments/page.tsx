'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, Printer, ReceiptText, TriangleAlert } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/utils';
import type { PaymentReportData } from '@/lib/commissionPaymentsPdf';

type Line = PaymentReportData['lines'][number];
type Method = 'PAYSTACK' | 'HUBTEL' | 'MANUAL';

const ghs = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const shiftMonth = (month: string, by: number) => { const [y, m] = month.split('-').map(Number); return ym(new Date(y, m - 1 + by, 1)); };
const monthLabel = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const METHOD: Record<Method, string> = { PAYSTACK: 'Paystack', HUBTEL: 'Hubtel', MANUAL: 'Marked paid by hand' };
const KIND_SHORT = { AGENT_COMPLETION: 'Completion', CLUSTER_LEADER: 'Cluster leader' } as const;
const STATUS: Record<Line['status'], { text: string; cls: string }> = {
  PAID: { text: 'Paid', cls: 'bg-emerald-100 text-emerald-800' },
  IN_PROGRESS: { text: 'In progress', cls: 'bg-blue-100 text-blue-800' },
  FAILED: { text: 'Failed', cls: 'bg-red-100 text-red-800' },
  NOT_PAID: { text: 'Not paid', cls: 'bg-amber-100 text-amber-800' },
};

/** After commission is sent: who was paid for a month, how, when, with references, fees and anyone still owed. */
export default function CommissionPaymentsPage() {
  const [month, setMonth] = useState(() => shiftMonth(ym(new Date()), -1));
  const [data, setData] = useState<PaymentReportData | null>(null);
  const [error, setError] = useState<{ month: string; text: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/commission-payouts/report/${month}`)
      .then(({ data }) => { if (live) { setData(data); setError(null); } })
      .catch((err) => { if (live) setError({ month, text: err?.response?.data?.error || 'Could not load the report' }); });
    return () => { live = false; };
  }, [month]);

  const shown = data?.month === month ? data : null;
  const failed = error?.month === month ? error.text : null;

  const downloadPdf = async () => {
    if (!shown) return;
    setPdfBusy(true);
    try {
      const { downloadCommissionPaymentsPdf } = await import('@/lib/commissionPaymentsPdf');
      downloadCommissionPaymentsPdf(shown);
    } finally {
      setPdfBusy(false);
    }
  };

  const downloadCsv = () => {
    if (!shown) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Month', 'Scheme', 'Name', 'Amount (GHS)', 'Status', 'Paid through', 'Reference', 'Paid on', 'Paid by', 'Fee (GHS)', 'Paid to', 'Network', 'Name on wallet', 'Failed tries', 'Last failure'],
      ...shown.lines.map((l) => [
        shown.month, KIND_SHORT[l.kind], l.name, l.amount.toFixed(2), STATUS[l.status].text, l.method ? METHOD[l.method] : '', l.reference ?? '',
        l.paidAt ? formatDateTime(l.paidAt) : '', l.paidBy ?? '', l.fee != null ? `${l.fee.toFixed(2)}${l.feeEstimated ? ' (est.)' : ''}` : '',
        l.phone ?? '', l.network ?? '', l.registeredName ?? '', l.failedTries, l.lastFailure ?? '',
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `commission-payments-${shown.month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const t = shown?.totals;
  const owed = t ? Math.round((t.notPaid + t.inProgress) * 100) / 100 : 0;
  const methods = t ? (Object.keys(t.byMethod) as Method[]).filter((k) => t.byMethod[k].count > 0) : [];

  return (
    <div className="space-y-5 pb-10">
      <header className="workspace-heading workspace-heading--work flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900 sm:text-2xl">
            <ReceiptText className="h-6 w-6" aria-hidden="true" /> Commission payments
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Who was paid agent completion commission and cluster leader pay for a month, how and when, with the payment reference for each person.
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
      {!shown && !failed && <p className="py-10 text-center text-sm text-gray-400">Loading…</p>}

      {shown && t && (
        <>
          {shown.sections.every((s) => s.status === 'NONE') ? (
            <p className="rounded-xl border bg-white px-4 py-6 text-center text-sm text-slate-600">
              {monthLabel(month)} has not been closed yet, so there is nothing to report. See <Link href="/admin/commission-funding" className="font-medium text-blue-700 hover:underline">Commission funding</Link> for what is owed so far.
            </p>
          ) : (
            <>
              <section className={`grid gap-3 rounded-xl border-2 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5 ${t.complete ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
                <div>
                  <p className="text-xs text-slate-600">Paid</p>
                  <p className="text-2xl font-bold tabular-nums text-emerald-800">{ghs(t.paid)}</p>
                  <p className="text-xs text-slate-600">{t.paidCount} of {shown.lines.length} payments</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">Still owed</p>
                  <p className={`text-2xl font-bold tabular-nums ${owed > 0 ? 'text-red-700' : 'text-emerald-800'}`}>{ghs(owed)}</p>
                  <p className="text-xs text-slate-600">{owed === 0 ? 'Nobody' : `${t.notPaidCount} not paid${t.inProgress > 0 ? `, ${ghs(t.inProgress)} in progress` : ''}`}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">{t.feesEstimated ? 'Fees (estimated)' : 'Fees'}</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900">{ghs(t.fees)}</p>
                  <p className="text-xs text-slate-600">{t.feesEstimated ? 'Paystack charges GHS 1 per transfer' : 'As reported by the gateway'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">Total owed for the month</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900">{ghs(t.total)}</p>
                  <p className={`text-xs font-semibold ${t.complete ? 'text-emerald-800' : 'text-amber-800'}`}>{t.complete ? 'Everyone has been paid' : 'Not everyone is paid yet'}</p>
                </div>
              </section>

              {shown.duplicates.length > 0 && (
                <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Possible double payment</p>
                    <ul className="mt-1 list-disc pl-5">
                      {shown.duplicates.map((d, i) => <li key={i}>{d.name}: {ghs(d.amount)} through {d.gateway} ({d.reference ?? 'no reference'}), {formatDateTime(d.at)}. Recover the extra amount.</li>)}
                    </ul>
                  </div>
                </div>
              )}

              <div className="grid gap-3 lg:grid-cols-3">
                {shown.sections.filter((s) => s.status !== 'NONE' || s.people > 0).map((s) => (
                  <section key={s.kind} className="operations-panel space-y-2 p-4">
                    <h2 className="font-semibold text-slate-900">{s.label}</h2>
                    <p className="text-xs text-slate-500">
                      {s.status === 'APPROVED' ? `Approved ${s.approvedAt ? formatDateTime(s.approvedAt) : ''}${s.approvedBy ? ` by ${s.approvedBy}` : ''}` : s.status === 'CLOSED' ? 'Closed, not approved yet' : 'Not closed'}
                    </p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      <dt className="text-slate-600">Total</dt><dd className="text-right tabular-nums">{ghs(s.total)}</dd>
                      <dt className="text-slate-600">Paid ({s.paidCount})</dt><dd className="text-right tabular-nums text-emerald-800">{ghs(s.paid)}</dd>
                      {s.inProgress > 0 && <><dt className="text-slate-600">In progress</dt><dd className="text-right tabular-nums">{ghs(s.inProgress)}</dd></>}
                      {s.notPaidCount > 0 && <><dt className="text-red-700">Not paid ({s.notPaidCount})</dt><dd className="text-right tabular-nums text-red-700">{ghs(s.notPaid)}</dd></>}
                    </dl>
                  </section>
                ))}
                <section className="operations-panel space-y-2 p-4">
                  <h2 className="font-semibold text-slate-900">Paid through</h2>
                  {methods.length === 0 ? <p className="text-sm text-slate-500">Nothing paid yet.</p> : (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      {methods.map((k) => (
                        <div key={k} className="contents">
                          <dt className="text-slate-600">{METHOD[k]} ({t.byMethod[k].count})</dt>
                          <dd className="text-right tabular-nums">{ghs(t.byMethod[k].amount)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {shown.firstPaidAt && (
                    <p className="text-xs text-slate-500">Paid {formatDateTime(shown.firstPaidAt)}{shown.lastPaidAt && shown.lastPaidAt !== shown.firstPaidAt ? ` to ${formatDateTime(shown.lastPaidAt)}` : ''}</p>
                  )}
                </section>
              </div>

              <section className="operations-panel min-w-0 overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="px-4 pt-3 text-left font-semibold text-slate-900">Payments for {monthLabel(shown.month)}</caption>
                  <thead>
                    <tr className="border-b text-left text-xs text-slate-500">
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Paid to</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Paid through · reference</th>
                      <th className="px-3 py-2 font-medium">Paid on · by</th>
                      <th className="px-3 py-2 text-right font-medium">Fee</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {shown.lines.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Nobody was owed commission for this month.</td></tr>
                    ) : shown.lines.map((l) => (
                      <tr key={`${l.kind}${l.recipientId}`} className="align-top">
                        <td className="px-3 py-2 text-slate-900">{l.name}<span className="block text-xs text-slate-500">{KIND_SHORT[l.kind]}</span></td>
                        <td className="px-3 py-2 tabular-nums text-slate-600">
                          {l.phone ? `${l.phone}${l.network ? ` · ${l.network}` : ''}` : '—'}
                          {l.registeredName && <span className="block text-xs text-slate-500">{l.registeredName}</span>}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[l.status].cls}`}>{STATUS[l.status].text}</span>
                          {l.lastFailure && <span className="mt-1 block max-w-xs text-xs text-red-700">{l.lastFailure}</span>}
                          {l.status === 'PAID' && l.failedTries > 0 && <span className="mt-1 block text-xs text-slate-500">after {l.failedTries} failed {l.failedTries === 1 ? 'try' : 'tries'}</span>}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{l.method ? METHOD[l.method] : '—'}{l.reference && <span className="block break-all text-xs text-slate-500">{l.reference}</span>}</td>
                        <td className="px-3 py-2 text-slate-600">{l.paidAt ? formatDateTime(l.paidAt) : '—'}{l.paidBy && <span className="block text-xs text-slate-500">{l.paidBy}</span>}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{l.fee != null ? `${l.fee.toFixed(2)}${l.feeEstimated ? '*' : ''}` : '—'}</td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums">{ghs(l.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {shown.lines.length > 0 && (
                    <tfoot>
                      <tr className="border-t font-semibold">
                        <td className="px-3 py-2" colSpan={5}>Total ({shown.lines.length} payments)</td>
                        <td className="px-3 py-2 text-right tabular-nums">{t.fees.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{ghs(t.total)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </section>
              <p className="text-xs text-slate-500">
                {t.feesEstimated && '* Paystack does not report its fee on each transfer; it charges GHS 1 per successful mobile money transfer. '}
                Produced {formatDateTime(shown.generatedAt)}.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
