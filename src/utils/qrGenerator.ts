import QRCode from 'qrcode';

export function getDeploymentOrigin(customOrigin?: string): string {
  if (customOrigin && customOrigin.trim()) {
    return customOrigin.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

export function buildRestaurantMenuUrl(
  slug: string,
  tableCode?: string,
  customOrigin?: string
): string {
  const origin = getDeploymentOrigin(customOrigin);
  const basePath = `/r/${encodeURIComponent(slug)}`;
  const fullPath = tableCode ? `${basePath}?table=${encodeURIComponent(tableCode)}` : basePath;
  return origin ? `${origin}${fullPath}` : fullPath;
}

export async function generateQrDataUrl(targetUrl: string, size = 320): Promise<string> {
  return QRCode.toDataURL(targetUrl, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#1C1917',
      light: '#FFFFFF',
    },
  });
}

/**
 * Renders a print-ready high-resolution QR table tent card onto a canvas
 * and downloads it as a clean PNG image.
 */
export async function downloadQrCardPng(params: {
  restaurantName: string;
  restaurantType: string;
  slug: string;
  tableLabel?: string;
  targetUrl: string;
}): Promise<void> {
  const { restaurantName, restaurantType, slug, tableLabel, targetUrl } = params;

  const width = 900;
  const height = 1180;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for PNG export.');
  }

  // Warm cream card canvas
  ctx.fillStyle = '#FAF8F5';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer frame
  ctx.strokeStyle = '#E7E0D6';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, width - 56, height - 56);

  // Top accent bar
  ctx.fillStyle = '#EA580C';
  ctx.fillRect(28, 28, width - 56, 14);

  // Restaurant Name
  ctx.fillStyle = '#1C1917';
  ctx.font = '700 52px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(restaurantName, width / 2, 134);

  // Restaurant subtitle
  ctx.fillStyle = '#57534E';
  ctx.font = '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(restaurantType, width / 2, 178);

  // Table identifier line
  const labelText = tableLabel ? `TABLE ${tableLabel.replace(/^table\s*/i, '')}` : 'DIGITAL MENU';
  ctx.fillStyle = '#EA580C';
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(labelText, width / 2, 248);

  // White QR mount box
  const qrBoxSize = 540;
  const qrBoxX = (width - qrBoxSize) / 2;
  const qrBoxY = 290;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
  ctx.strokeStyle = '#E7E0D6';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

  // Draw real QR image
  const qrDataUrl = await generateQrDataUrl(targetUrl, 480);
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, qrBoxX + 30, qrBoxY + 30, 480, 480);
      resolve();
    };
    img.onerror = () => reject(new Error('Failed to render QR code onto PNG canvas.'));
    img.src = qrDataUrl;
  });

  // Instruction text
  ctx.fillStyle = '#1C1917';
  ctx.font = '600 30px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('Scan to browse menu & order on WhatsApp', width / 2, 912);

  ctx.fillStyle = '#57534E';
  ctx.font = '400 21px monospace';
  const displayUrl = targetUrl.length > 54 ? `${targetUrl.slice(0, 51)}...` : targetUrl;
  ctx.fillText(displayUrl, width / 2, 962);

  // Hairline divider
  ctx.strokeStyle = '#E7E0D6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, 1028);
  ctx.lineTo(width - 140, 1028);
  ctx.stroke();

  // Powered by Intrahelp footer
  ctx.fillStyle = '#78716C';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('POWERED BY INTRAHELP DINE', width / 2, 1084);

  const fileSuffix = tableLabel ? `table-${tableLabel.toLowerCase()}` : 'main-menu';
  const link = document.createElement('a');
  link.download = `${slug}-${fileSuffix}-qr.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
