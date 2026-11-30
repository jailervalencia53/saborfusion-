import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { create } from 'fontkit';
import { readFileSync } from 'node:fs';
import { tableLabel } from './security';

@Injectable()
export class QrService {
  constructor(private readonly config: ConfigService) {}
  private readonly headingFont = readFileSync(require.resolve('@fontsource/playfair-display/files/playfair-display-latin-500-normal.woff'));
  private readonly interfaceFont = readFileSync(require.resolve('@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff'));
  private textPaths(text: string, fontBytes: Buffer, size: number, baseline: number): string {
    const font = create(fontBytes);
    if (!('layout' in font)) throw new Error('Fuente no compatible');
    const run = font.layout(text);
    const scale = size / font.unitsPerEm;
    let pen = 0;
    const paths = run.glyphs.map((glyph, index) => {
      const position = run.positions[index]!;
      const x = (pen + position.xOffset) * scale;
      pen += position.xAdvance;
      return `<path d="${glyph.path.toSVG()}" transform="translate(${x},${-position.yOffset * scale}) scale(${scale},${-scale})"/>`;
    }).join('');
    return `<g fill="#4A2C1D" transform="translate(${(800 - pen * scale) / 2},${baseline})">${paths}</g>`;
  }
  async render(number: number, token: string,base?:string) {
    const url = new URL(base??this.config.getOrThrow<string>('TABLE_PUBLIC_MENU_URL'));
    url.hash = new URLSearchParams({ qr: token }).toString();
    const rawQr = await QRCode.toBuffer(url.toString(), { type: 'png', width: 640, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#4A2C1D', light: '#EFE2CF' } });
    // Letras como trazados: no requiere fuentes instaladas en Windows o Docker.
    const labels = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="960">${this.textPaths('Saborfusión', this.headingFont, 48, 65)}${this.textPaths('RESTAURANT', this.interfaceFont, 17, 100)}${this.textPaths('Mesa ' + tableLabel(number), this.headingFont, 36, 152)}${this.textPaths('Escanea para descubrir nuestra carta', this.interfaceFont, 20, 885)}<path d="M355 922h90" stroke="#E0A526" stroke-width="3"/></svg>`);
    const png = await sharp({ create: { width: 800, height: 960, channels: 4, background: '#EFE2CF' } }).composite([{ input: labels }, { input: rawQr, left: 80, top: 180 }]).png().toBuffer();
    const pdf = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A5', margin: 30, info: { Title: `Saborfusión Restaurant - Mesa ${tableLabel(number)}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.rect(0, 0, doc.page.width, doc.page.height).fill('#EFE2CF');
      doc.fillColor('#4A2C1D').font(this.headingFont).fontSize(30).text('Saborfusión', 30, 38, { align: 'center' });
      doc.font(this.interfaceFont).fontSize(13).text('RESTAURANT', 30, 75, { align: 'center', characterSpacing: 3 });
      doc.font(this.headingFont).fontSize(32).text(`Mesa ${tableLabel(number)}`, 30, 120, { align: 'center' });
      doc.image(rawQr, (doc.page.width - 280) / 2, 175, { width: 280, height: 280 });
      doc.font(this.interfaceFont).fontSize(13).text('Escanea para descubrir nuestra carta', 30, 480, { align: 'center' });
      doc.fontSize(10).text('El personal debe abrir la mesa para activar pedidos.', 30, 512, { align: 'center' });
      doc.end();
    });
    return { url: url.toString(), pngBase64: png.toString('base64'), pdfBase64: pdf.toString('base64'), tableNumber: number };
  }
}
