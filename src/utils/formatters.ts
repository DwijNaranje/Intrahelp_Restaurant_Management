import { CheckoutFormData, OrderSnapshotItem, RestaurantConfig } from '../types/restaurant';

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

export function normalizeTableCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return '';
  const match = trimmed.match(/^(?:TABLE\s*)?T?0*(\d+)$/i);
  if (match) {
    const num = Number(match[1]);
    return `T${String(num).padStart(2, '0')}`;
  }
  return trimmed;
}

export function formatTableDisplay(code: string): string {
  const normalized = normalizeTableCode(code);
  const match = normalized.match(/^T(\d+)$/);
  if (match) {
    return `Table ${match[1]}`;
  }
  return normalized || 'Table';
}

export function sanitizeWhatsAppNumber(raw: string): string {
  return raw.replace(/[^\d]/g, '');
}

export function validateIndianPhone(raw: string): boolean {
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return true;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return true;
  return digits.length >= 10 && digits.length <= 13;
}

export function generateOrderId(): string {
  const num = Math.floor(10000 + Math.random() * 90000);
  return `ORD-SG-${num}`;
}

export function generateSessionCode(tableCode: string): string {
  const code = normalizeTableCode(tableCode) || 'TBL';
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SES-${code}-${rand}`;
}

export function generateBillNumber(): string {
  const num = Math.floor(10000 + Math.random() * 90000);
  return `BILL-SG-${num}`;
}

export function generatePaymentReference(prefix = 'PAY-SG'): string {
  const tsPart = Date.now().toString().slice(-4);
  const randPart = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${tsPart}${randPart}`;
}

export function generateSixDigitPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function formatElapsedDuration(startIso: string, nowMs = Date.now()): string {
  const start = new Date(startIso).getTime();
  if (!Number.isFinite(start)) return '0m 00s';
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${String(remMins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function getElapsedMinutes(startIso: string, nowMs = Date.now()): number {
  const start = new Date(startIso).getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, (nowMs - start) / 60000);
}

export function buildWhatsAppOrderMessage(params: {
  restaurant: RestaurantConfig;
  customer: CheckoutFormData;
  items: OrderSnapshotItem[];
  totalAmount: number;
  orderId: string;
}): string {
  const { restaurant, customer, items, totalAmount, orderId } = params;

  const itemLines = items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.name} x ${item.quantity} — ${formatINR(item.price)} each (${formatINR(item.subtotal)})`
    )
    .join('\n');

  const lines = [
    `*NEW DINE-IN ORDER — ${restaurant.name.toUpperCase()}*`,
    `Order ID: ${orderId} (via Intrahelp Dine)`,
    `────────────────────────`,
    `*Customer:* ${customer.customerName.trim()}`,
    `*Phone:* ${customer.customerPhone.trim()}`,
    `*Table:* ${customer.tableNumber.trim()}`,
    `────────────────────────`,
    `*Ordered Dishes:*`,
    itemLines,
    `────────────────────────`,
    `*Total Amount:* ${formatINR(totalAmount)}`,
    `*Payment:* Unpaid (Pay at restaurant counter after meal)`,
  ];

  if (customer.specialInstructions.trim()) {
    lines.push(`*Special Instructions:* ${customer.specialInstructions.trim()}`);
  }

  lines.push('');
  lines.push('Please confirm receipt of this order. Thank you!');

  return lines.join('\n');
}

export function buildWhatsAppUrl(whatsappNumber: string, message: string): string {
  const cleanNumber = sanitizeWhatsAppNumber(whatsappNumber);
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${cleanNumber}?text=${encoded}`;
}

export function formatDateTime(isoString: string): string {
  try {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return isoString;
  }
}

export function formatTimeShort(isoString: string): string {
  try {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return isoString;
  }
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number): string => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join(
    '\n'
  );
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function compressImageFileToDataUrl(
  file: File,
  maxWidth = 720,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode the selected image.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for image compression.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
