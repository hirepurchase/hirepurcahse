'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Loader2, Send, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { cn, formatCurrency, formatDate } from '@/lib/utils';

type Stage = 'NOT_STARTED' | 'OPEN' | 'NOT_CLOSED' | 'AWAITING_APPROVAL' | 'APPROVED' | 'PAID' | 'NOTHING';

interface Transfer { status: string; gateway: string; failureReason: string | null; at: string }

interface MonthDetail {
  month: string;
  ended: boolean;
  sales: Array<{ contractId: string; contractNumber: string; customerName: string; date: string; deposit: number; commissionKept: number; dueToCompany: number; paidIn: number; stillToPayIn: number; depositStatus: 'PAID_IN' | 'NOT_PAID_IN' }>;
  completion: {
    stage: Stage; stageLabel: string;
    settings: { amountPerCompletion: number; threshold: number; maxPerMonth: number | null };
    completedToDate: number; completedThisMonth: number; qualified: boolean; toGo: number;
    count: number; carriedOver: number; rate: number; total: number;
    paidAt: string | null; reference: string | null; transfer: Transfer | null;
    customers: Array<{ contractId: string; contractNumber: string; customerName: string | null; completedAt: string }>;
  };
  leader: null | {
    stage: Stage; stageLabel: string; agentCount: number; base: number; deductions: number; total: number;
    paidAt: string | null; reference: string | null; transfer: Transfer | null;
    lines: Array<{ label: string; count: number; explanation: string; payout: number }>;
  };
  totals: { saleCommission: number; stillToPayIn: number; monthlyEarned: number; monthlyPaid: number };
}

export const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};
export const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const STAGE_STYLE: Record<Stage, string> = {
  PAID: 'bg-emerald-100 text-emerald-800',
  APPROVED: 'bg-blue-100 text-blue-800',
  AWAITING_APPROVAL: 'bg-amber-100 text-amber-900',
  NOT_CLOSED: 'bg-amber-100 text-amber-900',
  OPEN: 'bg-slate-100 text-slate-700',
  NOTHING: 'bg-slate-100 text-slate-600',
  NOT_STARTED: 'bg-slate-100 text-slate-600',
};

function PaymentLine({ stage, total, paidAt, reference, transfer }: { stage: Stage; total: number; paidAt: string | null; reference: string | null; transfer: Transfer | null }) {
  if (stage === 'PAID') {
    return (
      <p className="flex items-start gap-1.5 text-sm text-emerald-800">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Paid {formatCurrency(total)}{paidAt ? ` on ${formatDate(paidAt)}` : ''}{reference ? ` · reference ${reference}` : ''}</span>
      </p>
    );
  }
  if (transfer && ['QUEUED', 'SENDING', 'PENDING'].includes(transfer.status)) {
    return <p className="flex items-center gap-1.5 text-sm text-blue-800"><Send className="h-4 w-4" aria-hidden="true" /> Being sent to your MoMo now</p>;
  }
  if (transfer && (transfer.status === 'FAILED' || transfer.status === 'REVERSED') && stage === 'APPROVED') {
    return (
      <p className="flex items-start gap-1.5 text-sm text-red-700">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>The last payment attempt did not go through{transfer.failureReason ? ` (${transfer.failureReason})` : ''}. The office will send it again; check your payout number is right.</span>
      </p>
    );
  }
  if (stage === 'APPROVED') return <p className="flex items-center gap-1.5 text-sm text-blue-800"><Clock className="h-4 w-4" aria-hidden="true" /> Approved: {formatCurrency(total)} will be sent to your MoMo</p>;
  return null;
}

/**
 * One month of an agent's or cluster leader's earnings in detail, with
 * whether each part has been paid.
 */
export default function MonthEarningsDetail({ month, onMonthChange, isLeader }: { month: string; onMonthChange: (m: string) => void; isLeader: boolean }) {
  const [data, setData] = useState<MonthDetail | null>(null);
  // Errors are kept with the month they belong to, so moving to another month clears them.
  const [failure, setFailure] = useState<{ month: string; message: string } | null>(null);

  useEffect(() => {
    let live = true;
    api.get(`/earnings/mine/month/${month}`)
      .then(({ data }) => { if (live) setData(data); })
      .catch((err) => { if (live) setFailure({ month, message: err?.response?.data?.error || 'Could not load that month.' }); });
    return () => { live = false; };
  }, [month]);

  const error = failure?.month === month ? failure.message : null;
  const loading = !error && data?.month !== month;

  const atLatest = month >= currentMonth();
  const c = data?.completion;
  const l = data?.leader;

  return (
    <section id="month-detail" className="operations-panel p-4 sm:p-5" aria-labelledby="month-detail-h">
      <div className="flex items-center justify-between gap-2">
        <button className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" onClick={() => onMonthChange(shiftMonth(month, -1))} aria-label="Previous month">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-center">
          <h2 id="month-detail-h" className="text-base font-semibold text-gray-900">{monthLabel(month)}</h2>
          <p className="text-xs text-gray-500">{data && !data.ended ? 'This month so far' : 'Earnings in detail'}</p>
        </div>
        <button className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30" onClick={() => onMonthChange(shiftMonth(month, 1))} disabled={atLatest} aria-label="Next month">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
      ) : !data || !c ? (
        <div className="flex min-h-32 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
      ) : (
        <div className={cn('mt-3 space-y-5', loading && 'opacity-60')}>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-gray-600">Kept from sales</dt><dd className="mt-0.5 font-bold tabular-nums">{formatCurrency(data.totals.saleCommission)}</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-gray-600">Monthly pay earned</dt><dd className="mt-0.5 font-bold tabular-nums">{formatCurrency(data.totals.monthlyEarned)}</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-gray-600">Of which paid</dt><dd className="mt-0.5 font-bold tabular-nums text-emerald-700">{formatCurrency(data.totals.monthlyPaid)}</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-gray-600">Deposits still to pay in</dt><dd className={cn('mt-0.5 font-bold tabular-nums', data.totals.stillToPayIn > 0 && 'text-red-700')}>{formatCurrency(data.totals.stillToPayIn)}</dd></div>
          </dl>

          {/* Completion commission */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900">Completion commission</h3>
              <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STAGE_STYLE[c.stage])}>{c.stageLabel}</span>
            </div>
            {c.stage === 'NOT_STARTED' ? (
              <p className="text-sm text-gray-600">Completion commission had not started this month.</p>
            ) : (
              <>
                <p className="text-sm text-gray-700">
                  {c.completedThisMonth} customer{c.completedThisMonth === 1 ? '' : 's'} finished paying this month · {c.completedToDate} in total so far
                  {c.qualified ? '' : ` · ${c.toGo} more to qualify`}.
                </p>
                {c.total > 0 && (
                  <p className="text-sm text-gray-900">
                    <strong>{c.count} × {formatCurrency(c.rate)} = {formatCurrency(c.total)}</strong>
                    {c.carriedOver > 0 && <span className="text-blue-700"> · {c.carriedOver} more carried to the next month</span>}
                  </p>
                )}
                <PaymentLine stage={c.stage} total={c.total} paidAt={c.paidAt} reference={c.reference} transfer={c.transfer} />
                {c.customers.length > 0 && (
                  <details className="rounded-lg border">
                    <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-blue-700">{c.stage === 'PAID' ? 'Customers paid for' : 'Customers included'} ({c.customers.length})</summary>
                    <ul className="max-h-60 divide-y divide-gray-100 overflow-y-auto px-3 text-sm">
                      {c.customers.map((x) => (
                        <li key={x.contractId} className="flex flex-wrap justify-between gap-2 py-1.5">
                          <span className="min-w-0"><span className="font-mono text-xs">{x.contractNumber}</span>{x.customerName ? ` · ${x.customerName}` : ''}</span>
                          <span className="text-xs text-gray-500">finished {formatDate(x.completedAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </div>

          {/* Cluster leader pay */}
          {isLeader && l && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-900">Cluster leader pay</h3>
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STAGE_STYLE[l.stage])}>{l.stageLabel}</span>
              </div>
              {l.lines.length > 0 ? (
                <ul className="divide-y divide-gray-100 rounded-lg border px-3 text-sm">
                  {l.lines.map((x) => (
                    <li key={x.label} className="flex items-start justify-between gap-3 py-2">
                      <span className="min-w-0"><span className="font-medium">{x.label}</span><span className="block text-xs text-gray-500">{x.explanation}</span></span>
                      <span className={cn('shrink-0 tabular-nums font-semibold', x.payout < 0 ? 'text-red-700' : 'text-gray-900')}>{formatCurrency(x.payout)}</span>
                    </li>
                  ))}
                  {l.base > 0 && <li className="flex justify-between py-2"><span>Base pay</span><span className="tabular-nums font-semibold">{formatCurrency(l.base)}</span></li>}
                  <li className="flex justify-between py-2 font-semibold"><span>Total</span><span className="tabular-nums">{formatCurrency(l.total)}</span></li>
                </ul>
              ) : <p className="text-sm text-gray-600">Nothing earned from your cluster this month.</p>}
              <PaymentLine stage={l.stage} total={l.total} paidAt={l.paidAt} reference={l.reference} transfer={l.transfer} />
            </div>
          )}

          {/* Sales */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">Your sales ({data.sales.length})</h3>
            {data.sales.length === 0 ? (
              <p className="text-sm text-gray-600">No sales approved this month.</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-lg border px-3 text-sm">
                {data.sales.map((s) => (
                  <li key={s.contractId} className="flex flex-wrap items-start justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{s.contractNumber}</span> · {s.customerName}
                      <span className="block text-xs text-gray-500">{formatDate(s.date)} · deposit {formatCurrency(s.deposit)}</span>
                    </span>
                    <span className="ml-auto text-right">
                      <span className="block font-semibold tabular-nums">{formatCurrency(s.commissionKept)} kept</span>
                      <span className={cn('block text-xs', s.depositStatus === 'PAID_IN' ? 'text-emerald-700' : 'text-red-700')}>
                        {s.depositStatus === 'PAID_IN' ? 'Deposit paid in' : `${formatCurrency(s.stillToPayIn)} still to pay in`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
