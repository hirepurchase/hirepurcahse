import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

type Kind = 'AGENT_COMPLETION' | 'CLUSTER_LEADER';
type Stage = 'BEFORE_START' | 'OPEN' | 'CLOSED' | 'APPROVED';
type LineState = 'PAID' | 'IN_PROGRESS' | 'READY' | 'NO_NUMBER' | 'NOT_APPROVED';

export interface FundingReportData {
  month: string;
  gateway: 'PAYSTACK' | 'HUBTEL';
  balance: number | null;
  sections: Array<{ kind: Kind; label: string; stage: Stage; people: number; total: number; paid: number; inProgress: number; toPay: number; noNumber: number; noNumberPeople: number }>;
  lines: Array<{ kind: Kind; name: string; amount: number; state: LineState; payoutNumber: string | null; network: string | null }>;
  earlier: Array<{ kind: Kind; label: string; month: string; people: number; amount: number }>;
  totals: { total: number; paid: number; inProgress: number; toPay: number; noNumber: number; earlier: number; needed: number; topUp: number | null };
  generatedAt: string;
}

const ghs = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthLabel = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const GATEWAY = { PAYSTACK: 'Paystack', HUBTEL: 'Hubtel' } as const;
const KIND: Record<Kind, string> = { AGENT_COMPLETION: 'Completion', CLUSTER_LEADER: 'Cluster leader' };
const STAGE: Record<Stage, string> = { BEFORE_START: 'Not counted', OPEN: 'Not closed (can change)', CLOSED: 'Closed, awaiting approval', APPROVED: 'Approved' };
const STATE: Record<LineState, string> = { PAID: 'Paid', IN_PROGRESS: 'In progress', READY: 'Ready to send', NOT_APPROVED: 'Awaiting approval', NO_NUMBER: 'No payout number' };
const GREEN: [number, number, number] = [4, 120, 87];
const HEAD: [number, number, number] = [30, 41, 59];

/** A4 PDF of the commission funding report: how much to put in the payout account, and who is owed. */
export function downloadCommissionFundingPdf(r: FundingReportData, opts: { feePerPayment: number; payments: number }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const M = 14;
  const fees = Math.round(opts.feePerPayment * opts.payments * 100) / 100;
  const needed = Math.round((r.totals.needed + fees) * 100) / 100;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Commission funding', M, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  doc.text(`${monthLabel(r.month)}  |  Payout account: ${GATEWAY[r.gateway]}`, M, 27);
  doc.setTextColor(0, 0, 0);

  // The headline box, sized to its text.
  let y = 33;
  const parts = [`${ghs(r.totals.toPay)} for ${monthLabel(r.month)}`];
  if (r.totals.earlier > 0) parts.push(`${ghs(r.totals.earlier)} still owed from earlier approved months`);
  if (fees > 0) parts.push(`${ghs(fees)} fees (${opts.payments} payments x ${ghs(opts.feePerPayment)})`);
  doc.setFontSize(9);
  const breakdown: string[] = doc.splitTextToSize(parts.join(' + '), W - 2 * M - 8);
  const hasBalanceLine = r.balance !== null || r.gateway === 'HUBTEL';
  const lineY = y + 22 + breakdown.length * 4.2;
  const boxH = (hasBalanceLine ? lineY + 4 : lineY - 1) - y;
  doc.setDrawColor(167, 243, 208);
  doc.setFillColor(236, 253, 245);
  doc.roundedRect(M, y, W - 2 * M, boxH, 2, 2, 'FD');
  doc.setFontSize(10);
  doc.text(`Amount needed in the ${GATEWAY[r.gateway]} account to pay everyone still owed`, M + 4, y + 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...GREEN);
  doc.text(ghs(needed), M + 4, y + 16);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(breakdown, M + 4, y + 22);
  if (r.balance !== null) {
    const short = needed > r.balance;
    doc.text(`Paystack balance now: ${ghs(r.balance)}`, M + 4, lineY);
    doc.setFont('helvetica', 'bold');
    if (short) doc.setTextColor(185, 28, 28); else doc.setTextColor(...GREEN);
    doc.text(short ? `Top up: ${ghs(Math.round((needed - r.balance) * 100) / 100)}` : 'The balance covers it', W - M - 4, lineY, { align: 'right' });
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
  } else if (r.gateway === 'HUBTEL') {
    doc.text('Check the Hubtel disbursement account balance in the Hubtel dashboard.', M + 4, lineY);
  }
  y += boxH + 6;

  if (r.sections.some((s) => s.stage === 'OPEN' && s.total > 0)) {
    doc.setFontSize(9);
    doc.setTextColor(146, 64, 14);
    doc.text('Some figures are not closed yet and can still change. Close and approve the month to fix the amounts.', M, y, { maxWidth: W - 2 * M });
    doc.setTextColor(0, 0, 0);
    y += 7;
  }

  // By scheme.
  autoTable(doc, {
    startY: y,
    head: [['Scheme', 'Status', 'People', 'Total', 'Paid', 'In progress', 'Still to pay', 'No number']],
    body: r.sections.map((s) => [s.label, STAGE[s.stage], String(s.people), ghs(s.total), ghs(s.paid), ghs(s.inProgress), ghs(s.toPay), s.noNumber > 0 ? `${ghs(s.noNumber)} (${s.noNumberPeople})` : '-']),
    styles: { fontSize: 7.8, cellPadding: 1.6 },
    headStyles: { fillColor: HEAD },
    columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 24 }, 2: { halign: 'right', cellWidth: 'wrap' }, 3: { halign: 'right', cellWidth: 'wrap' }, 4: { halign: 'right', cellWidth: 'wrap' }, 5: { halign: 'right', cellWidth: 'wrap' }, 6: { halign: 'right', fontStyle: 'bold', cellWidth: 'wrap' }, 7: { halign: 'right', cellWidth: 'wrap' } },
    margin: { left: M, right: M },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;

  if (r.earlier.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Still owed from earlier months (approved, not paid)', M, y);
    doc.setFont('helvetica', 'normal');
    autoTable(doc, {
      startY: y + 2,
      head: [['Scheme', 'Month', 'People', 'Amount']],
      body: r.earlier.map((e) => [e.label, monthLabel(e.month), String(e.people), ghs(e.amount)]),
      styles: { fontSize: 8.5, cellPadding: 1.8 },
      headStyles: { fillColor: HEAD },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
      margin: { left: M, right: M },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  }

  // Who is owed.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Who is owed for ${monthLabel(r.month)}`, M, y);
  doc.setFont('helvetica', 'normal');
  autoTable(doc, {
    startY: y + 2,
    head: [['Name', 'Scheme', 'Payout number', 'Status', 'Amount']],
    body: r.lines.length
      ? r.lines.map((l) => [l.name, KIND[l.kind], l.payoutNumber ? `${l.payoutNumber}${l.network ? ` (${l.network})` : ''}` : '-', STATE[l.state], ghs(l.amount)])
      : [[{ content: 'Nobody is owed commission for this month.', colSpan: 5, styles: { halign: 'center' } }]],
    foot: r.lines.length ? [[{ content: 'Total', colSpan: 4 }, { content: ghs(r.totals.total), styles: { halign: 'right' } }]] : undefined,
    styles: { fontSize: 8.5, cellPadding: 1.8 },
    headStyles: { fillColor: HEAD },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    showFoot: 'lastPage',
    columnStyles: { 4: { halign: 'right' } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 3) {
        const v = String(d.cell.raw);
        if (v === 'No payout number') d.cell.styles.textColor = [185, 28, 28];
        else if (v === 'Paid') d.cell.styles.textColor = GREEN;
      }
    },
    margin: { left: M, right: M },
  });

  const pages = doc.getNumberOfPages();
  const generated = new Date(r.generatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Worked out ${generated}`, M, doc.internal.pageSize.getHeight() - 8);
    doc.text(`Page ${i} of ${pages}`, W - M, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
  }
  doc.save(`commission-funding-${r.month}.pdf`);
}
