export interface DailyCourierExcelRow {
  name: string;
  phone: string;
  vehicle: string;
  date: string;
  openedAt: string;
  closedAt: string;
  totalHours: number;
  ordersCount: number;
  earnings: number;
  custodyAmount: number;
  custodyNotes: string;
  collectedCash: number;
  totalSettlement: number;
  shiftStatus: string;
}

export interface DailyShiftExcelRow {
  courierName: string;
  courierPhone: string;
  openedAt: string;
  closedAt: string;
  hours: number;
  ordersCount: number;
  earnings: number;
  status: string;
}

export interface DailyCustodyExcelRow {
  courierName: string;
  courierPhone: string;
  date: string;
  amount: number;
  notes: string;
  updatedAt: string;
}

export interface CustomerExcelRow {
  name: string;
  phone: string;
  email: string;
  points: number;
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: string;
  createdAt: string;
  status: string;
}

type CellVal = string | number;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSpreadsheetCell(raw: string): string {
  if (!raw) return '';
  return /^\s*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
}

function colLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(
  rows: { cells: CellVal[]; styleIndex?: number }[],
  colWidths: number[]
): string {
  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const sAttr = row.styleIndex ? ` s="${row.styleIndex}"` : '';
      const cellsXml = row.cells
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${sAttr}><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${sAttr}><is><t>${escapeXml(sanitizeSpreadsheetCell(String(val ?? '')))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}" ht="${rIdx === 0 ? 26 : 22}" customHeight="1">${cellsXml}</row>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="22"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

// Standard CRC-32 for uncompressed ZIP (STORE) OOXML generation
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; content: string }[]): Blob {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes = enc.encode(entry.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(eocd),
  ];

  return new Blob(blobParts, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function exportDailyCourierExcel(opts: {
  date: string;
  courierRows: DailyCourierExcelRow[];
  shiftRows: DailyShiftExcelRow[];
  custodyRows?: DailyCustodyExcelRow[];
}): void {
  const { date, courierRows, shiftRows, custodyRows = [] } = opts;

  const totalHours = Number(
    courierRows.reduce((s, r) => s + r.totalHours, 0).toFixed(2)
  );
  const totalOrders = courierRows.reduce((s, r) => s + r.ordersCount, 0);
  const totalEarnings = Number(
    courierRows.reduce((s, r) => s + r.earnings, 0).toFixed(2)
  );
  const totalCustody = Number(
    courierRows.reduce((s, r) => s + Number(r.custodyAmount || 0), 0).toFixed(2)
  );
  const totalCollectedCash = Number(
    courierRows.reduce((s, r) => s + Number(r.collectedCash || 0), 0).toFixed(2)
  );
  const totalSettlementSum = Number(
    courierRows.reduce((s, r) => s + Number(r.totalSettlement || 0), 0).toFixed(2)
  );

  const summarySheetRows: { cells: CellVal[]; styleIndex?: number }[] = [
    {
      styleIndex: 1,
      cells: [
        'اسم المندوب',
        'رقم الموبايل',
        'الوسيلة',
        'التاريخ',
        'فتح الشفت الساعة',
        'قفل الشفت الساعة',
        'إجمالي ساعات اليوم',
        'عدد الأوردرات',
        'أرباح التوصيل (ج.م)',
        'العهدة اليومية (ج.م)',
        'ملاحظات العهدة',
        'تحصيل الأوردرات (ج.م)',
        'إجمالي المطلوب توريده (ج.م)',
        'حالة الشفت',
      ],
    },
    ...courierRows.map((r) => ({
      cells: [
        r.name,
        r.phone,
        r.vehicle,
        r.date,
        r.openedAt,
        r.closedAt,
        r.totalHours,
        r.ordersCount,
        r.earnings,
        Number(r.custodyAmount || 0),
        r.custodyNotes || '—',
        Number(r.collectedCash || 0),
        Number(r.totalSettlement || 0),
        r.shiftStatus,
      ],
    })),
    {
      styleIndex: 2,
      cells: [
        'الإجمالي',
        `${courierRows.length} مندوب`,
        '',
        date,
        '',
        '',
        totalHours,
        totalOrders,
        totalEarnings,
        totalCustody,
        '',
        totalCollectedCash,
        totalSettlementSum,
        '',
      ],
    },
  ];

  const shiftsSheetRows: { cells: CellVal[]; styleIndex?: number }[] = [
    {
      styleIndex: 1,
      cells: [
        'المندوب',
        'رقم الموبايل',
        'وقت فتح الشفت',
        'وقت قفل الشفت',
        'عدد الساعات',
        'عدد الأوردرات',
        'أرباح الشفت (ج.م)',
        'الحالة',
      ],
    },
    ...shiftRows.map((sh) => ({
      cells: [
        sh.courierName,
        sh.courierPhone,
        sh.openedAt,
        sh.closedAt,
        sh.hours,
        sh.ordersCount,
        sh.earnings,
        sh.status,
      ],
    })),
  ];

  const custodySheetRows: { cells: CellVal[]; styleIndex?: number }[] = [
    {
      styleIndex: 1,
      cells: [
        'المندوب',
        'رقم الموبايل',
        'التاريخ',
        'قيمة العهدة (ج.م)',
        'ملاحظات',
        'آخر تحديث',
      ],
    },
    ...custodyRows.map((c) => ({
      cells: [
        c.courierName,
        c.courierPhone,
        c.date,
        Number(c.amount || 0),
        c.notes || '—',
        c.updatedAt,
      ],
    })),
    {
      styleIndex: 2,
      cells: [
        'إجمالي العهدة',
        `${custodyRows.length} سجل`,
        date,
        Number(custodyRows.reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)),
        '',
        '',
      ],
    },
  ];

  const sheet1Xml = buildWorksheetXml(summarySheetRows, [
    22, 16, 14, 14, 18, 18, 18, 15, 18, 18, 24, 20, 22, 16,
  ]);
  const sheet2Xml = buildWorksheetXml(shiftsSheetRows, [
    22, 16, 20, 20, 14, 15, 18, 14,
  ]);
  const sheet3Xml = buildWorksheetXml(custodySheetRows, [
    22, 16, 14, 18, 28, 22,
  ]);

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const relsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    `<sheet name="تقرير المناديب اليومي" sheetId="1" r:id="rId1"/>` +
    `<sheet name="تفاصيل الشفتات" sheetId="2" r:id="rId2"/>` +
    `<sheet name="سجل العهد اليومية" sheetId="3" r:id="rId3"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>` +
    `<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="3">` +
    `<font><sz val="11"/><name val="Arial"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>` +
    `</fonts>` +
    `<fills count="4">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="3">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const blob = buildZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
    { name: 'xl/worksheets/sheet3.xml', content: sheet3Xml },
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `eldawly-couriers-${date}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportCustomersExcel(rows: CustomerExcelRow[], fileDate?: string): void {
  const dateSuffix = fileDate || new Date().toISOString().slice(0, 10);
  const totalOrders = rows.reduce((s, r) => s + Number(r.ordersCount || 0), 0);
  const totalSpent = Number(rows.reduce((s, r) => s + Number(r.totalSpent || 0), 0).toFixed(2));
  const totalPoints = rows.reduce((s, r) => s + Number(r.points || 0), 0);

  const customerSheetRows: { cells: CellVal[]; styleIndex?: number }[] = [
    {
      styleIndex: 1,
      cells: [
        'اسم العميل',
        'رقم الموبايل',
        'البريد الإلكتروني',
        'النقاط',
        'عدد الطلبات',
        'إجمالي الطلبات (ج.م)',
        'آخر طلب',
        'تاريخ التسجيل',
        'الحالة',
      ],
    },
    ...rows.map((r) => ({
      cells: [
        r.name || 'عميل الدولي',
        r.phone || '—',
        r.email || '—',
        Number(r.points || 0),
        Number(r.ordersCount || 0),
        Number(r.totalSpent || 0),
        r.lastOrderAt || '—',
        r.createdAt || '—',
        r.status || 'نشط',
      ],
    })),
    {
      styleIndex: 2,
      cells: [
        'الإجمالي',
        `${rows.length} عميل`,
        '',
        totalPoints,
        totalOrders,
        totalSpent,
        '',
        dateSuffix,
        '',
      ],
    },
  ];

  const sheetXml = buildWorksheetXml(customerSheetRows, [22, 16, 26, 12, 14, 20, 20, 20, 14]);

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const relsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    `<sheet name="بيانات العملاء" sheetId="1" r:id="rId1"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="3">` +
    `<font><sz val="11"/><name val="Arial"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>` +
    `</fonts>` +
    `<fills count="4">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="3">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const blob = buildZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `eldawly-customers-${dateSuffix}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
