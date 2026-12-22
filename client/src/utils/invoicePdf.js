import { jsPDF } from 'jspdf';
import { toISTFull } from '../lib/utils';

const sanitizeFilename = (val) =>
  String(val || 'invoice')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const createInvoicePdfFile = ({
  restaurantName = 'Yummy Bites',
  gstin = '',
  sessionId = '',
  tableLabel = 'Dine-In',
  paymentMethod = 'Cash',
  placedAt = new Date().toISOString(),
  customerName = '',
  customerPhone = '',
  items = [],
  orders = [],
  subtotal = 0,
  discountAmount = 0,
  taxBreakdown = [],
  taxAmount = 0,
  grandTotal = 0
}) => {
  const doc = new jsPDF({ unit: 'pt', format: [280, 640] });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const maxWidth = pageWidth - margin * 2;
  let y = 24;

  const ensureSpace = (needed = 24) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 24) {
      doc.addPage([280, 640]);
      y = 24;
    }
  };

  // Consolidate items if caller passed orders array without flat items list
  let flatItems = Array.isArray(items) && items.length > 0 ? items : [];
  if (flatItems.length === 0 && Array.isArray(orders) && orders.length > 0) {
    flatItems = orders.flatMap((o) =>
      (o.items || []).filter((it) => !it.is_cancelled)
    );
  }

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(String(restaurantName || 'Yummy Bites'), pageWidth / 2, y, { align: 'center' });
  y += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  if (gstin) {
    doc.text(`GSTIN: ${gstin}`, pageWidth / 2, y, { align: 'center' });
    y += 11;
  }
  doc.text('TAX INVOICE', pageWidth / 2, y, { align: 'center' });
  y += 10;

  doc.setDrawColor(180);
  doc.line(margin, y, pageWidth - margin, y);
  y += 12;

  // Meta rows
  const metaRows = [
    `Bill No: #${sessionId || 'POS'}`,
    `Channel: ${tableLabel}`,
    `Date: ${toISTFull(placedAt)} IST`,
    `Payment: ${paymentMethod}`
  ];
  if (customerName) metaRows.push(`Guest: ${customerName}`);
  if (customerPhone) metaRows.push(`Phone: ${customerPhone}`);

  doc.setFontSize(8);
  for (const row of metaRows) {
    doc.text(row, margin, y);
    y += 11;
  }

  y += 2;
  doc.line(margin, y, pageWidth - margin, y);
  y += 12;

  // Table Headers
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ITEM', margin, y);
  doc.text('QTY', pageWidth - margin - 68, y, { align: 'right' });
  doc.text('AMT', pageWidth - margin, y, { align: 'right' });
  y += 8;
  doc.line(margin, y, pageWidth - margin, y);
  y += 12;

  // Line items
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  for (const it of flatItems) {
    const qty = Number(it.quantity) || 1;
    const isComp = Boolean(it.is_complimentary);
    const lineAmt = isComp ? 0 : (Number(it.total) || (Number(it.price) || 0) * qty);
    const nameStr = `${it.name || 'Item'}${isComp ? ' (COMP)' : ''}`;
    const wrapped = doc.splitTextToSize(nameStr, maxWidth - 82);
    ensureSpace(wrapped.length * 10 + 18);

    doc.setFont('helvetica', 'bold');
    doc.text(wrapped, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(qty), pageWidth - margin - 68, y, { align: 'right' });
    doc.text(`Rs. ${lineAmt.toFixed(2)}`, pageWidth - margin, y, { align: 'right' });
    y += wrapped.length * 10;

    const noteText = (it.special_notes || it.specialNotes || '').trim();
    if (noteText) {
      const noteLines = doc.splitTextToSize(`Note: ${noteText}`, maxWidth - 10);
      doc.setFontSize(7);
      doc.setTextColor(100);
      doc.text(noteLines, margin + 4, y);
      doc.setTextColor(0);
      doc.setFontSize(8);
      y += noteLines.length * 9;
    }
    y += 4;
  }

  ensureSpace(90);
  doc.line(margin, y, pageWidth - margin, y);
  y += 12;

  const drawSummaryRow = (label, valStr, bold = false, fontSize = 8.5) => {
    ensureSpace(16);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.text(label, margin, y);
    doc.text(valStr, pageWidth - margin, y, { align: 'right' });
    y += 13;
  };

  drawSummaryRow('Subtotal', `Rs. ${(Number(subtotal) || 0).toFixed(2)}`);
  if (Number(discountAmount) > 0) {
    drawSummaryRow('Discount', `-Rs. ${Number(discountAmount).toFixed(2)}`);
  }
  if (Array.isArray(taxBreakdown) && taxBreakdown.length > 0) {
    for (const t of taxBreakdown) {
      const label = `${t.name}${t.type === 'percent' ? ` (${t.rate}%)` : ''}`;
      drawSummaryRow(label, `+Rs. ${(Number(t.amount) || 0).toFixed(2)}`);
    }
  } else if (Number(taxAmount) > 0) {
    drawSummaryRow('Taxes & Charges', `+Rs. ${Number(taxAmount).toFixed(2)}`);
  }

  y += 2;
  doc.line(margin, y, pageWidth - margin, y);
  y += 15;
  drawSummaryRow('GRAND TOTAL', `Rs. ${(Number(grandTotal) || 0).toFixed(2)}`, true, 11);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(90);
  doc.text('Thank you for ordering with us!', pageWidth / 2, y, { align: 'center' });
  doc.setTextColor(0);

  const filename = `Invoice_${sanitizeFilename(sessionId || tableLabel)}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { doc, blob, file, filename };
};

export const downloadInvoicePdf = (invoiceData) => {
  const { doc, filename } = createInvoicePdfFile(invoiceData);
  doc.save(filename);
  return filename;
};

export const shareInvoicePdfWhatsApp = async (invoiceData, rawPhone = '') => {
  const { doc, file, filename } = createInvoicePdfFile(invoiceData);
  const cleanPhone = String(rawPhone || '').replace(/\D/g, '');
  const formattedPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

  // Prefer native file share when browser supports attaching PDF directly (mobile Chrome / Edge / iOS)
  if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${invoiceData.restaurantName || 'Yummy Bites'} Invoice`,
          text: `Invoice PDF for ${invoiceData.tableLabel || 'your order'} — Total Rs. ${invoiceData.grandTotal}`
        });
        return { sharedNatively: true, filename };
      }
    } catch (err) {
      if (err?.name === 'AbortError') return { sharedNatively: false, cancelled: true, filename };
    }
  }

  // Desktop fallback: download the PDF file locally & open WhatsApp chat to attach the downloaded PDF
  doc.save(filename);
  const summaryLines = [
    `*${invoiceData.restaurantName || 'Yummy Bites'} — Invoice PDF*`,
    `Bill No: #${invoiceData.sessionId || 'POS'}`,
    `Channel: ${invoiceData.tableLabel || 'Dine-In'}`,
    `Total Paid: Rs. ${Number(invoiceData.grandTotal || 0).toFixed(2)} (${invoiceData.paymentMethod || 'Cash'})`,
    `(Attached PDF: ${filename})`
  ].join('\n');
  const waUrl = formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${encodeURIComponent(summaryLines)}`
    : `https://wa.me/?text=${encodeURIComponent(summaryLines)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return { sharedNatively: false, filename };
};
