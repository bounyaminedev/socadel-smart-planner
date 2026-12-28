export type PdfScheduleEntry = {
  region: string;
  city: string;
  sector: string | null;
  startTime: string;
  endTime: string;
  endsNextDay: boolean;
};

type PdfProgram = {
  programDate: Date;
  entries: PdfScheduleEntry[];
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LEFT = 42;
const RIGHT = 553;
const TOP = 785;
const BOTTOM = 58;

function winAnsi(value: string): number[] {
  const special: Record<number, number> = {
    0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84,
    0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
    0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
    0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
    0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
    0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f
  };
  return Array.from(value).map((character) => {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) return code;
    return special[code] ?? 0x3f;
  });
}

function pdfText(value: string, x: number, y: number, size = 10, bold = false): string {
  const hex = winAnsi(value).map((code) => code.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td <${hex}> Tj ET`;
}

function wrap(value: string, maxChars: number): string[] {
  const words = value.trim().split(/\\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : ['—'];
}

function makePages(program: PdfProgram): string[][] {
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(program.programDate);
  const entries = [...program.entries].sort((a, b) =>
    a.region.localeCompare(b.region, 'fr') ||
    a.city.localeCompare(b.city, 'fr') ||
    (a.sector ?? '').localeCompare(b.sector ?? '', 'fr') ||
    a.startTime.localeCompare(b.startTime)
  );
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = TOP;

  const startPage = () => {
    commands = [
      pdfText('SOCADEL · SMART PLANNER', LEFT, 812, 9, true),
      pdfText('PROGRAMME DE RATIONNEMENT ÉLECTRIQUE', LEFT, 780, 15, true),
      pdfText(`Date du programme : ${date}`, LEFT, 758, 10),
      '0.78 G 42 742 m 553 742 l S 0 G'
    ];
    y = 718;
  };
  const finishPage = () => {
    commands.push('0.82 G 42 45 m 553 45 l S 0 G');
    commands.push(pdfText('Document généré à partir des données contrôlées et validées.', LEFT, 29, 8));
    pages.push(commands);
  };
  const ensureSpace = (height: number) => {
    if (y - height < BOTTOM) {
      finishPage();
      startPage();
    }
  };

  startPage();
  let currentRegion = '';
  for (const entry of entries) {
    if (entry.region !== currentRegion) {
      ensureSpace(38);
      if (currentRegion) y -= 7;
      currentRegion = entry.region;
      commands.push('0.91 g 42 ' + (y - 5) + ' 511 24 re f 0 g');
      commands.push(pdfText(currentRegion.toLocaleUpperCase('fr'), 52, y + 3, 11, true));
      y -= 31;
    }
    const location = entry.sector ? `${entry.city} · ${entry.sector}` : entry.city;
    const locationLines = wrap(location, 56);
    const time = `${entry.startTime} – ${entry.endTime}${entry.endsNextDay ? ' (lendemain)' : ''}`;
    const height = Math.max(28, locationLines.length * 12 + 14);
    ensureSpace(height);
    commands.push(pdfText(locationLines[0], 54, y, 9, true));
    commands.push(pdfText(time, 410, y, 9, true));
    for (let i = 1; i < locationLines.length; i++) {
      commands.push(pdfText(locationLines[i], 54, y - i * 12, 8));
    }
    commands.push('0.9 G 52 ' + (y - height + 5) + ' m 543 ' + (y - height + 5) + ' l S 0 G');
    y -= height;
  }
  if (!entries.length) commands.push(pdfText('Aucune ligne disponible.', LEFT, y, 10));
  finishPage();

  return pages;
}

export function generateProgramPdf(program: PdfProgram): Buffer {
  const pages = makePages(program);
  const objects: string[] = [];
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((commands, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const stream = commands.join('\\n');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\\nstream\\n${stream}\\nendstream`;
  });

  let document = '%PDF-1.4\\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(document, 'ascii');
    document += `${id} 0 obj\\n${objects[id]}\\nendobj\\n`;
  }
  const xrefOffset = Buffer.byteLength(document, 'ascii');
  document += `xref\\n0 ${objects.length}\\n0000000000 65535 f \\n`;
  for (let id = 1; id < objects.length; id++) {
    document += `${String(offsets[id]).padStart(10, '0')} 00000 n \\n`;
  }
  document += `trailer\\n<< /Size ${objects.length} /Root 1 0 R >>\\nstartxref\\n${xrefOffset}\\n%%EOF`;
  return Buffer.from(document, 'ascii');
}
