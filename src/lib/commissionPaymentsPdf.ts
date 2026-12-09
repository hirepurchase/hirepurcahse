import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

type Kind = 'AGENT_COMPLETION' | 'CLUSTER_LEADER';
type LineStatus = 'PAID' | 'IN_PROGRESS' | 'FAILED' | 'NOT_PAID';
type Method = 'PAYSTACK' | 'HUBTEL' | 'MANUAL';

export interface PaymentReportData {
  month: string;
  sections: Array<{ kind: Kind; label: string; status: 'NONE' | 'CLOSED' | 'APPROVED'; approvedAt: string | null; approvedBy: string | null; people: number; total: number; paid: number; paidCount: number; inProgress: number; notPaid: number; notPaidCount: number }>;
  lines: Array<{ kind: Kind; recipientId: string; name: string; amount: number; status: LineStatus; method: Method | null; paidAt: string | null; paidBy: string | null; phone: string | null; network: string | null; registeredName: string | null; reference: string | null; fee: number | null; feeEstimated: boolean; failedTries: number; lastFailure: string | null }>;
  duplicates: Array<{ kind: Kind; name: string; amount: number; gateway: string; reference: string | null; at: string }>;
  totals: { total: number; paid: number; paidCount: number; byMethod: Record<Method, { count: number; amount: number }>; fees: number; feesEstimated: boolean; inProgress: number; notPaid: number; notPaidCount: number; failedTries: number; complete: boolean };
  firstPaidAt: string | null;
  lastPaidAt: string | null;
  generatedAt: string;
}

const ghs = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthLabel = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
export const METHOD_LABEL: Record<Method, string> = { PAYSTACK: 'Paystack', HUBTEL: 'Hubtel', MANUAL: 'Marked paid by hand' };
const KIND: Record<Kind, string> = { AGENT_COMPLETION: 'Completion', CLUSTER_LEADER: 'Cluster leader' };
const STATUS: Record<LineStatus, string> = { PAID: 'Paid', IN_PROGRESS: 'In progress', FAILED: 'Failed', NOT_PAID: 'Not paid' };
const GREEN: [number, number, number] = [4, 120, 87];
const RED: [number, number, number] = [185, 28, 28];
const AMBER: [number, number, number] = [146, 64, 14];
const HEAD: [number, number, number] = [30, 41, 59];
const lastY = (doc: jsPDF) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

/** A4 landscape PDF of the commission payment report: who was paid, how, when, and anyone still owed. */
export function downloadCommissionPaymentsPdf(r: PaymentReportData) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Commission payment report', M, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  const span = r.firstPaidAt ? `  |  Paid ${day(r.firstPaidAt)}${r.lastPaidAt && day(r.lastPaidAt) !== day(r.firstPaidAt) ? ` to ${day(r.lastPaidAt)}` : ''}` : '';
  doc.text(`${monthLabel(r.month)}${span}`, M, 25);
  doc.setTextColor(0, 0, 0);

  // Headline box.
  let y = 30;
  const t = r.totals;
  const boxH = 24;
  const done = t.complete;
  doc.setDrawColor(...(done ? [167, 243, 208] as [number, number, number] : [253, 230, 138] as [number, number, number]));
  doc.setFillColor(...(done ? [236, 253, 245] as [number, number, number] : [255, 251, 235] as [number, number, number]));
  doc.roundedRect(M, y, W - 2 * M, boxH, 2, 2, 'FD');
  const col = (W - 2 * M) / 4;
  const stat = (i: number, label: string, value: string, sub: string, color: [number, number, number] = [0, 0, 0]) => {
    const x = M + 4 + i * col;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(label, x, y + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...color);
    doc.text(value, x, y + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(doc.splitTextToSize(sub, col - 6), x, y + 19);
    doc.setTextColor(0, 0, 0);
  };
  stat(0, 'Paid', ghs(t.paid), `${t.paidCount} of ${r.lines.length} payments`, GREEN);
  stat(1, 'Still owed', ghs(t.notPaid + t.inProgress), t.notPaidCount === 0 && t.inProgress === 0 ? 'Nobody' : `${t.notPaidCount} not paid${t.inProgress > 0 ? `, ${ghs(t.inProgress)} in progress` : ''}`, t.notPaid + t.inProgress > 0 ? RED : GREEN);
  stat(2, t.feesEstimated ? 'Fees (estimated)' : 'Fees', ghs(t.fees), t.feesEstimated ? 'Paystack: GHS 1 per transfer' : 'As reported by the gateway');
  stat(3, 'Total owed for the month', ghs(t.total), done ? 'Everyone has been paid' : 'Not everyone is paid yet', done ? GREEN : AMBER);
  y += boxH + 6;

  if (r.duplicates.length) {
    doc.setFontSize(9.5);
    doc.setTextColor(...RED);
    doc.setFont('helvetica', 'bold');
    const msg = `Possible double payment: ${r.duplicates.map((d) => `${d.name} ${ghs(d.amount)} (${d.gateway} ${d.reference ?? ''})`).join('; ')}. Recover the extra amount.`;
    const lines = doc.splitTextToSize(msg, W - 2 * M);
    doc.text(lines, M, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    y += lines.length * 4.5 + 3;
  }

  // Summary by scheme and by method.
  autoTable(doc, {
    startY: y,
    head: [['Scheme', 'Approved', 'People', 'Total', 'Paid', 'In progress', 'Not paid']],
    body: r.sections.filter((s) => s.status !== 'NONE' || s.people > 0).map((s) => [
      s.label,
      s.status === 'APPROVED' ? (s.approvedAt ? `${day(s.approvedAt)}${s.approvedBy ? ` by ${s.approvedBy}` : ''}` : 'Approved') : s.status === 'CLOSED' ? 'Closed, not approved' : 'Not closed',
      String(s.people), ghs(s.total), `${ghs(s.paid)} (${s.paidCount})`, s.inProgress > 0 ? ghs(s.inProgress) : '-', s.notPaidCount > 0 ? `${ghs(s.notPaid)} (${s.notPaidCount})` : '-',
    ]),
    styles: { fontSize: 8.5, cellPadding: 1.8 },
    headStyles: { fillColor: HEAD },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
    tableWidth: (W - 2 * M) * 0.66,
    margin: { left: M },
  });
  const methods = (Object.keys(t.byMethod) as Method[]).filter((k) => t.byMethod[k].count > 0);
  autoTable(doc, {
    startY: y,
    head: [['Paid through', 'Payments', 'Amount']],
    body: methods.length ? methods.map((k) => [METHOD_LABEL[k], String(t.byMethod[k].count), ghs(t.byMethod[k].amount)]) : [[{ content: 'Nothing paid yet', colSpan: 3, styles: { halign: 'center' } }]],
    styles: { fontSize: 8.5, cellPadding: 1.8 },
    headStyles: { fillColor: HEAD },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
    margin: { left: M + (W - 2 * M) * 0.69, right: M },
  });
  y = Math.max(lastY(doc), y + 10) + 8;

  // Every payment.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Payments for ${monthLabel(r.month)}`, M, y);
  doc.setFont('helvetica', 'normal');
  autoTable(doc, {
    startY: y + 2,
    head: [['Name', 'Scheme', 'Paid to', 'Status', 'Paid through', 'Reference', 'Paid on', 'By', 'Fee', 'Amount']],
    body: r.lines.length
      ? r.lines.map((l) => [
          l.name,
          KIND[l.kind],
          l.phone ? `${l.phone}${l.network ? ` (${l.network})` : ''}${l.registeredName ? `\n${l.registeredName}` : ''}` : '-',
          l.status === 'PAID' ? 'Paid' : `${STATUS[l.status]}${l.lastFailure ? `\n${l.lastFailure}` : ''}`,
          l.method ? METHOD_LABEL[l.method] : '-',
          l.reference ?? '-',
          when(l.paidAt),
          l.paidBy ?? '-',
          l.fee != null ? `${l.fee.toFixed(2)}${l.feeEstimated ? '*' : ''}` : '-',
          ghs(l.amount),
        ])
      : [[{ content: 'Nobody was owed commission for this month.', colSpan: 10, styles: { halign: 'center' } }]],
    foot: r.lines.length ? [[{ content: `Total (${r.lines.length} payments)`, colSpan: 8 }, { content: t.fees.toFixed(2), styles: { halign: 'right' } }, { content: ghs(t.total), styles: { halign: 'right' } }]] : undefined,
    showFoot: 'lastPage',
    styles: { fontSize: 7.6, cellPadding: 1.5, valign: 'top' },
    headStyles: { fillColor: HEAD },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 34 }, 3: { cellWidth: 38 }, 5: { cellWidth: 36 }, 8: { halign: 'right', cellWidth: 12 }, 9: { halign: 'right', fontStyle: 'bold', cellWidth: 26 } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 3) {
        const v = String(d.cell.raw);
        if (v === 'Paid') d.cell.styles.textColor = GREEN;
        else if (v.startsWith('Failed') || v.startsWith('Not paid')) d.cell.styles.textColor = RED;
        else d.cell.styles.textColor = AMBER;
      }
    },
    margin: { left: M, right: M },
  });
  y = lastY(doc) + 5;

  const notes: string[] = [];
  if (t.feesEstimated) notes.push('* Paystack does not report its fee on each transfer; it charges GHS 1 per successful mobile money transfer.');
  if (t.failedTries > 0) notes.push(`${t.failedTries} payment attempt(s) failed or were reversed during the month; the table shows the final result for each person.`);
  if (notes.length) {
    if (y > H - 20) { doc.addPage(); y = 18; }
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    for (const n of notes) { const ls = doc.splitTextToSize(n, W - 2 * M); doc.text(ls, M, y); y += ls.length * 3.8; }
    doc.setTextColor(0, 0, 0);
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Commission payment report, ${monthLabel(r.month)}  |  Produced ${when(r.generatedAt)}`, M, H - 7);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 7, { align: 'right' });
  }
  doc.save(`commission-payments-${r.month}.pdf`);
}
