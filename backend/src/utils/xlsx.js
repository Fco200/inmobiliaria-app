'use strict';

// Generador mínimo de libros XLSX (Office Open XML) sin dependencias externas.
//
// Se usa para los reportes de gerencia: hojas con tablas formateadas, datos
// generales y GRÁFICAS nativas de Excel (barras y pastel). No se usan librerías
// como xlsx/exceljs para no sumar peso ni romper el despliegue: aquí sólo se
// arma el paquete ZIP (con zlib, incluido en Node) y el XML que Excel espera.
//
// Modelo de una hoja:
//   {
//     name: 'RESUMEN',
//     columns: [26, 16, 16, ...],           // anchos en caracteres
//     rows: [                                // filas de celdas
//       { height: 24, cells: [{ v: 'Hola', s: 'title' }, null, 12] },
//       ...
//     ],
//     merges: [[filaIni, colIni, filaFin, colFin]],   // índices 0-based
//     autoFilter: { fromRow, toRow, fromCol, toCol },
//     freezeRows: 4,
//     charts: [
//       {
//         type: 'bar' | 'pie',
//         title: 'Cobranza',
//         anchor: { fromCol, fromRow, toCol, toRow },
//         categories: ['A', 'B'],
//         series: [{ name: 'Cobrado', values: [10, 20], color: '2E7D32',
//                    numberFormat: '#,##0.00' }],
//         numberFormat: '#,##0',
//         legend: true,
//         showValues: false,
//       },
//     ],
//   }
//
// Cada celda acepta un valor simple (string/number/Date) o { v, s } donde
// `s` es el nombre de un estilo de STYLE_NAMES.

const zlib = require('zlib');

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// ── Utilidades XML ──────────────────────────────────────────────────────────
function xmlText(value) {
  return String(value == null ? '' : value)
    // Caracteres de control no permitidos por XML 1.0.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function xmlAttr(value) {
  return xmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ── ZIP ─────────────────────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Empaqueta [{ name, data:Buffer }] en un ZIP válido (deflate).
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  entries.forEach((entry) => {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nombres UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    locals.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centrals.push(central, name);
    offset += local.length + name.length + compressed.length;
  });

  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuffer, end]);
}

// ── Estilos ─────────────────────────────────────────────────────────────────
const NUM_FORMATS = [
  { id: 164, code: '"$"#,##0.00' },
  { id: 165, code: 'dd/mm/yyyy' },
  { id: 166, code: 'dd/mm/yyyy hh:mm' },
];

const FONTS = [
  '<font><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/></font>',
  '<font><b/><sz val="16"/><color rgb="FF0E2233"/><name val="Calibri"/></font>',
  '<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>',
  '<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
  '<font><b/><sz val="11"/><color rgb="FF0E2233"/><name val="Calibri"/></font>',
  '<font><b/><sz val="16"/><color rgb="FFC9A227"/><name val="Calibri"/></font>',
  '<font><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>',
  '<font><b/><sz val="16"/><color rgb="FF0E2233"/><name val="Calibri"/></font>',
  '<font><b/><sz val="11"/><color rgb="FF1B7F4B"/><name val="Calibri"/></font>',
  '<font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Calibri"/></font>',
  '<font><b/><sz val="22"/><color rgb="FF0E2233"/><name val="Calibri"/></font>',
  '<font><sz val="10"/><color rgb="FF334155"/><name val="Calibri"/></font>',
];

const FILLS = [
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1D4E6C"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0E2233"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>',
];

const BORDERS = [
  '<border><left/><right/><top/><bottom/><diagonal/></border>',
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFD5DEE8"/></bottom><diagonal/></border>',
  '<border><left/><right/><top style="thin"><color rgb="FF0E2233"/></top><bottom/><diagonal/></border>',
  '<border><left style="thin"><color rgb="FFD5DEE8"/></left><right style="thin"><color rgb="FFD5DEE8"/></right><top style="thin"><color rgb="FFD5DEE8"/></top><bottom style="thin"><color rgb="FFD5DEE8"/></bottom><diagonal/></border>',
];

// name → definición. font/fill/border/numFmt son índices en las tablas de arriba.
const STYLES = {
  default: {},
  coverTitle: { font: 11 },
  title: { font: 1 },
  subtitle: { font: 2 },
  section: { font: 3, fill: 4, align: { vertical: 'center' } },
  header: { font: 4, fill: 2, border: 3, align: { horizontal: 'center', vertical: 'center', wrapText: true } },
  headerLeft: { font: 4, fill: 2, border: 3, align: { vertical: 'center', wrapText: true } },
  text: { border: 3, align: { vertical: 'top' } },
  wrap: { border: 3, align: { vertical: 'top', wrapText: true } },
  money: { numFmt: 164, border: 3, align: { horizontal: 'right', vertical: 'top' } },
  number: { numFmt: 3, border: 3, align: { horizontal: 'right', vertical: 'top' } },
  percent: { numFmt: 9, border: 3, align: { horizontal: 'center', vertical: 'top' } },
  date: { numFmt: 165, border: 3, align: { horizontal: 'center', vertical: 'top' } },
  datetime: { numFmt: 166, border: 3, align: { horizontal: 'center', vertical: 'top' } },
  totalText: { font: 5, fill: 3, border: 2, align: { vertical: 'top' } },
  totalMoney: { font: 5, fill: 3, border: 2, numFmt: 164, align: { horizontal: 'right' } },
  totalNumber: { font: 5, fill: 3, border: 2, numFmt: 3, align: { horizontal: 'right' } },
  kpiLabel: { font: 7, fill: 5, border: 3, align: { vertical: 'center', wrapText: true } },
  kpiValueNumber: { font: 8, fill: 5, border: 3, numFmt: 3, align: { horizontal: 'right', vertical: 'center' } },
  kpiValueMoney: { font: 8, fill: 5, border: 3, numFmt: 164, align: { horizontal: 'right', vertical: 'center' } },
  kpiValueText: { font: 8, fill: 5, border: 3, align: { vertical: 'center', wrapText: true } },
  center: { border: 3, align: { horizontal: 'center', vertical: 'top' } },
  muted: { font: 12, border: 3, align: { vertical: 'top' } },
  goodMoney: { font: 9, border: 3, numFmt: 164, align: { horizontal: 'right', vertical: 'top' } },
  badMoney: { font: 10, border: 3, numFmt: 164, align: { horizontal: 'right', vertical: 'top' } },
};

const STYLE_NAMES = Object.keys(STYLES);
const STYLE_INDEX = STYLE_NAMES.reduce((acc, name, index) => {
  acc[name] = index;
  return acc;
}, {});

function stylesXml() {
  const xfs = STYLE_NAMES.map((name) => {
    const style = STYLES[name];
    const attrs = [
      `numFmtId="${style.numFmt || 0}"`,
      `fontId="${style.font || 0}"`,
      `fillId="${style.fill || 0}"`,
      `borderId="${style.border || 0}"`,
      'xfId="0"',
    ];
    if (style.numFmt) attrs.push('applyNumberFormat="1"');
    if (style.font) attrs.push('applyFont="1"');
    if (style.fill) attrs.push('applyFill="1"');
    if (style.border) attrs.push('applyBorder="1"');
    if (style.align) {
      attrs.push('applyAlignment="1"');
      const align = [];
      if (style.align.horizontal) align.push(`horizontal="${style.align.horizontal}"`);
      if (style.align.vertical) align.push(`vertical="${style.align.vertical}"`);
      if (style.align.wrapText) align.push('wrapText="1"');
      return `<xf ${attrs.join(' ')}><alignment ${align.join(' ')}/></xf>`;
    }
    return `<xf ${attrs.join(' ')}/>`;
  });

  return `${XML_HEADER}
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="${NUM_FORMATS.length}">${NUM_FORMATS.map((f) => `<numFmt numFmtId="${f.id}" formatCode="${xmlAttr(f.code)}"/>`).join('')}</numFmts>
<fonts count="${FONTS.length}">${FONTS.join('')}</fonts>
<fills count="${FILLS.length}">${FILLS.join('')}</fills>
<borders count="${BORDERS.length}">${BORDERS.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

// ── Celdas y hojas ──────────────────────────────────────────────────────────
function columnName(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

function dateSerial(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const utc = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  );
  return (utc - EXCEL_EPOCH) / 86400000;
}

function normalizeCell(cell) {
  if (cell === null || cell === undefined || cell === '') return null;
  if (typeof cell === 'object' && !(cell instanceof Date)) {
    if (!('v' in cell)) return null;
    return { value: cell.v, style: cell.s };
  }
  return { value: cell, style: undefined };
}

function styleFor(cell, value) {
  if (cell.style !== undefined) {
    if (typeof cell.style === 'number') return cell.style;
    return STYLE_INDEX[cell.style] || 0;
  }
  if (value instanceof Date) return STYLE_INDEX.date;
  return 0;
}

function cellXml(cell, rowIndex, colIndex) {
  const normalized = normalizeCell(cell);
  if (!normalized) return '';
  const { value } = normalized;
  const ref = `${columnName(colIndex)}${rowIndex + 1}`;
  const style = styleFor(normalized, value);
  const sAttr = style ? ` s="${style}"` : '';

  if (value instanceof Date) {
    const serial = dateSerial(value);
    if (serial === null) return '';
    return `<c r="${ref}"${sAttr}><v>${serial}</v></c>`;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}"${sAttr} t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  const text = xmlText(value);
  return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

// Valor plano de una celda (para nombres de columnas de una tabla de Excel).
function plainCellValue(cell) {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'object' && !(cell instanceof Date)) {
    return cell.v === null || cell.v === undefined ? '' : String(cell.v);
  }
  return String(cell);
}

// Tabla nativa de Excel (ListObject). Excel la reconoce como "Tabla" con sus
// filtros y estilo, no sólo como un rango con formato.
function tableXml(table, tableId) {
  const headers = Array.isArray(table.headers) ? table.headers : [];
  const ref = `${columnName(table.fromCol)}${table.fromRow + 1}:${columnName(table.toCol)}${table.toRow + 1}`;
  const columns = headers.map((label, index) => {
    const name = String(label || '').trim() || `Columna ${index + 1}`;
    return `<tableColumn id="${index + 1}" name="${xmlAttr(name)}"/>`;
  }).join('');
  return `${XML_HEADER}
<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${tableId}" name="${xmlAttr(table.name)}" displayName="${xmlAttr(table.name)}" ref="${ref}" totalsRowShown="0">
<autoFilter ref="${ref}"/>
<tableColumns count="${headers.length}">${columns}</tableColumns>
<tableStyleInfo name="${xmlAttr(table.style || 'TableStyleMedium2')}" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>
</table>`;
}

function sheetXml(sheet, drawingRel, tableRels) {
  const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
  let maxCol = 0;
  rows.forEach((row) => {
    const cells = Array.isArray(row) ? row : row.cells || [];
    maxCol = Math.max(maxCol, cells.length);
  });
  const lastCol = columnName(Math.max(0, maxCol - 1));
  const lastRow = Math.max(1, rows.length);

  const cols = (sheet.columns || []).map((width, index) => {
    const w = typeof width === 'object' ? width.width : width;
    return `<col min="${index + 1}" max="${index + 1}" width="${Number(w) || 12}" customWidth="1"/>`;
  }).join('');

  const sheetRows = rows.map((row, rowIndex) => {
    const cells = Array.isArray(row) ? row : row.cells || [];
    const height = !Array.isArray(row) && row.height ? ` ht="${row.height}" customHeight="1"` : '';
    const content = cells.map((cell, colIndex) => cellXml(cell, rowIndex, colIndex)).join('');
    return `<row r="${rowIndex + 1}"${height}>${content}</row>`;
  }).join('');

  const freeze = Number(sheet.freezeRows) || 0;
  const pane = freeze
    ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/>`
    : '';

  const hasTables = Array.isArray(tableRels) && tableRels.length > 0;

  let autoFilter = '';
  // Si la hoja ya tiene tablas nativas, el filtro lo aporta cada tabla.
  if (sheet.autoFilter && !hasTables) {
    const f = sheet.autoFilter;
    autoFilter = `<autoFilter ref="${columnName(f.fromCol || 0)}${(f.fromRow || 0) + 1}:${columnName(f.toCol)}${(f.toRow || 0) + 1}"/>`;
  }

  let merges = '';
  if (Array.isArray(sheet.merges) && sheet.merges.length) {
    const cells = sheet.merges.map((m) => {
      const [r1, c1, r2, c2] = m;
      return `<mergeCell ref="${columnName(c1)}${r1 + 1}:${columnName(c2)}${r2 + 1}"/>`;
    }).join('');
    merges = `<mergeCells count="${sheet.merges.length}">${cells}</mergeCells>`;
  }

  const drawing = drawingRel ? `<drawing r:id="${drawingRel}"/>` : '';
  const tableParts = hasTables
    ? `<tableParts count="${tableRels.length}">${tableRels.map((rel) => `<tablePart r:id="${rel}"/>`).join('')}</tableParts>`
    : '';

  return `${XML_HEADER}
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${lastCol}${lastRow}"/>
<sheetViews><sheetView workbookViewId="0"${sheet.tabSelected ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
${cols ? `<cols>${cols}</cols>` : ''}
<sheetData>${sheetRows}</sheetData>
${autoFilter}
${merges}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
${drawing}
${tableParts}
</worksheet>`;
}

// ── Gráficas ────────────────────────────────────────────────────────────────
function richTitle(title) {
  if (!title) return '';
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="es-MX" sz="1300" b="1"/><a:t>${xmlText(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`;
}

// Referencia absoluta a un rango de la hoja oculta de datos. Se entrecomilla
// el nombre porque puede llevar espacios ("DATOS GRAFICAS").
function sheetRange(sheetName, range) {
  return `'${String(sheetName || '').replace(/'/g, "''")}'!${range}`;
}

// Las gráficas se enlazan a celdas reales (strRef/numRef) en vez de llevar sólo
// datos literales. Excel, Excel en línea, WPS y visores móviles dibujan de
// forma confiable las series cuando apuntan a un rango, y la caché incluida
// permite ver los valores aun antes de que el visor recalcule.
function catXml(categories, ref, sheetName) {
  const list = Array.isArray(categories) ? categories : [];
  const pts = list.map((value, index) => `<c:pt idx="${index}"><c:v>${xmlText(value)}</c:v></c:pt>`).join('');
  const cache = `<c:strCache><c:ptCount val="${list.length}"/>${pts}</c:strCache>`;
  if (ref) return `<c:cat><c:strRef><c:f>${xmlText(sheetRange(sheetName, ref))}</c:f>${cache}</c:strRef></c:cat>`;
  return `<c:cat><c:strLit><c:ptCount val="${list.length}"/>${pts}</c:strLit></c:cat>`;
}

function valXml(values, numberFormat, ref, sheetName) {
  const list = Array.isArray(values) ? values : [];
  const pts = list.map((value, index) => `<c:pt idx="${index}"><c:v>${Number(value) || 0}</c:v></c:pt>`).join('');
  const format = xmlText(numberFormat || 'General');
  const cache = `<c:numCache><c:formatCode>${format}</c:formatCode><c:ptCount val="${list.length}"/>${pts}</c:numCache>`;
  if (ref) return `<c:val><c:numRef><c:f>${xmlText(sheetRange(sheetName, ref))}</c:f>${cache}</c:numRef></c:val>`;
  return `<c:val><c:numLit><c:formatCode>${format}</c:formatCode><c:ptCount val="${list.length}"/>${pts}</c:numLit></c:val>`;
}

// Nombre de la serie: también apunta a la celda del encabezado cuando existe.
function seriesNameXml(name, ref, sheetName) {
  const text = xmlText(name || '');
  if (ref) {
    return `<c:tx><c:strRef><c:f>${xmlText(sheetRange(sheetName, ref))}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${text}</c:v></c:pt></c:strCache></c:strRef></c:tx>`;
  }
  return `<c:tx><c:v>${text}</c:v></c:tx>`;
}

function solidFill(color) {
  return `<c:spPr><a:solidFill><a:srgbClr val="${xmlAttr(color || '1D4E6C')}"/></a:solidFill></c:spPr>`;
}

function dLblsXml(showValues) {
  if (!showValues) return '';
  return '<c:dLbls><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>';
}

function barChartXml(chart) {
  const id = 100000 + Number(chart.__index || 0) * 10;
  const catAxis = id + 1;
  const valAxis = id + 2;
  const numberFormat = chart.numberFormat || '#,##0';
  const refs = chart.__refs || {};
  const seriesRefs = Array.isArray(refs.series) ? refs.series : [];

  const series = (chart.series || []).map((serie, index) => {
    const serieRef = seriesRefs[index] || {};
    return `
<c:ser>
<c:idx val="${index}"/><c:order val="${index}"/>
${seriesNameXml(serie.name, serieRef.name, refs.sheet)}
${solidFill(serie.color)}
<c:invertIfNegative val="0"/>
${dLblsXml(chart.showValues)}
${catXml(chart.categories || [], refs.cat, refs.sheet)}
${valXml(serie.values || [], serie.numberFormat || numberFormat, serieRef.values, refs.sheet)}
</c:ser>`;
  }).join('');

  const legend = (chart.series || []).length > 1 || chart.legend
    ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>'
    : '';

  return `${XML_HEADER}
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:date1904 val="0"/><c:lang val="es-MX"/><c:roundedCorners val="0"/>
<c:chart>
${richTitle(chart.title)}
<c:plotArea>
<c:layout/>
<c:barChart>
<c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>
${series}
<c:gapWidth val="70"/><c:overlap val="-10"/>
<c:axId val="${catAxis}"/><c:axId val="${valAxis}"/>
</c:barChart>
<c:catAx>
<c:axId val="${catAxis}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>
<c:numFmt formatCode="General" sourceLinked="1"/>
<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>
<c:crossAx val="${valAxis}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/>
</c:catAx>
<c:valAx>
<c:axId val="${valAxis}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>
<c:numFmt formatCode="${xmlAttr(numberFormat)}" sourceLinked="0"/>
<c:majorGridlines/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>
<c:crossAx val="${catAxis}"/><c:crosses val="autoZero"/><c:crossBetween val="between"/>
</c:valAx>
</c:plotArea>
${legend}
<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/>
</c:chart>
</c:chartSpace>`;
}

function pieChartXml(chart) {
  const categories = chart.categories || [];
  const serie = (chart.series || [])[0] || { values: [], color: '1D4E6C' };
  const refs = chart.__refs || {};
  const serieRef = (Array.isArray(refs.series) && refs.series[0]) || {};
  const colors = chart.colors || ['1D4E6C', 'C9A227', '1B7F4B', 'B91C1C', '64748B', '7C3AED'];
  const points = categories.map((_, index) => `
<c:dPt><c:idx val="${index}"/><c:bubble3D val="0"/>${solidFill(colors[index % colors.length])}</c:dPt>`).join('');

  return `${XML_HEADER}
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:date1904 val="0"/><c:lang val="es-MX"/><c:roundedCorners val="0"/>
<c:chart>
${richTitle(chart.title)}
<c:plotArea>
<c:layout/>
<c:pieChart>
<c:varyColors val="1"/>
<c:ser>
<c:idx val="0"/><c:order val="0"/>
${seriesNameXml(serie.name, serieRef.name, refs.sheet)}
${points}
<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="1"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="1"/></c:dLbls>
${catXml(categories, refs.cat, refs.sheet)}
${valXml(serie.values || [], chart.numberFormat || '#,##0', serieRef.values, refs.sheet)}
</c:ser>
<c:firstSliceAng val="0"/>
</c:pieChart>
</c:plotArea>
<c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend>
<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/>
</c:chart>
</c:chartSpace>`;
}

function chartXml(chart) {
  return chart.type === 'pie' ? pieChartXml(chart) : barChartXml(chart);
}

function drawingXml(charts) {
  const anchors = charts.map((chart, index) => {
    const a = chart.anchor || {};
    const fromCol = Math.max(0, Number(a.fromCol) || 0);
    const fromRow = Math.max(0, Number(a.fromRow) || 0);
    const toCol = Math.max(fromCol + 2, Number(a.toCol) || fromCol + 8);
    const toRow = Math.max(fromRow + 2, Number(a.toRow) || fromRow + 16);
    return `<xdr:twoCellAnchor editAs="oneCell">
<xdr:from><xdr:col>${fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
<xdr:to><xdr:col>${toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
<xdr:graphicFrame macro="">
<xdr:nvGraphicFramePr><xdr:cNvPr id="${index + 2}" name="Gráfica ${index + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>
<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${index + 1}"/></a:graphicData></a:graphic>
</xdr:graphicFrame>
<xdr:clientData/>
</xdr:twoCellAnchor>`;
  }).join('');

  return `${XML_HEADER}
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${anchors}
</xdr:wsDr>`;
}

// Hoja oculta con los datos de todas las gráficas del libro. Cada gráfica usa
// un bloque: encabezado (categoría + nombre de cada serie) y una fila por punto.
// Devuelve la hoja y deja en cada chart.__refs el rango exacto al que apuntar.
function buildChartDataSheet(prepared, sheetName) {
  const rows = [];
  prepared.forEach((sheet) => {
    (sheet.charts || []).forEach((chart) => {
      const series = Array.isArray(chart.series) ? chart.series : [];
      const categories = Array.isArray(chart.categories) ? chart.categories.slice() : [];
      const length = Math.max(
        1,
        categories.length,
        ...series.map((serie) => (Array.isArray(serie.values) ? serie.values.length : 0))
      );
      while (categories.length < length) categories.push(String(categories.length + 1));
      chart.categories = categories;

      series.forEach((serie) => {
        const values = Array.isArray(serie.values) ? serie.values : [];
        serie.values = Array.from({ length }, (_, index) => Number(values[index]) || 0);
      });

      rows.push({
        height: 18,
        cells: [
          { v: 'Categoría', s: 'headerLeft' },
          ...series.map((serie, index) => ({ v: serie.name || `Serie ${index + 1}`, s: 'headerLeft' })),
        ],
      });
      const headerRow = rows.length; // fila 1-based para las fórmulas

      for (let index = 0; index < length; index += 1) {
        rows.push({
          height: 15,
          cells: [
            { v: String(categories[index] == null ? '' : categories[index]) },
            ...series.map((serie) => ({ v: Number(serie.values[index]) || 0 })),
          ],
        });
      }

      const firstRow = headerRow + 1;
      const lastRow = headerRow + length;
      const col = (index) => columnName(index);
      chart.__refs = {
        sheet: sheetName,
        cat: `$${col(0)}$${firstRow}:$${col(0)}$${lastRow}`,
        series: series.map((_, index) => ({
          name: `$${col(index + 1)}$${headerRow}`,
          values: `$${col(index + 1)}$${firstRow}:$${col(index + 1)}$${lastRow}`,
        })),
      };

      rows.push({ height: 8, cells: [] });
    });
  });

  return {
    name: sheetName,
    hidden: true,
    freezeRows: 0,
    columns: [28, ...Array(12).fill(16)],
    rows,
    charts: [],
    tables: [],
  };
}

// ── Libro ───────────────────────────────────────────────────────────────────
function safeSheetName(name, used) {
  let base = String(name || 'Hoja').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Hoja';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tail = ` (${suffix})`;
    candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function buildWorkbook(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new Error('El libro necesita al menos una hoja');

  const used = new Set();
  const prepared = sheets.map((sheet, index) => ({
    ...sheet,
    name: safeSheetName(sheet.name, used),
    charts: Array.isArray(sheet.charts) ? sheet.charts : [],
    tables: Array.isArray(sheet.tables) ? sheet.tables : [],
    index,
  }));

  // Todas las gráficas se alimentan de una hoja oculta con rangos reales.
  // Así el archivo se dibuja igual en Excel de escritorio, Excel en línea y
  // visores móviles, que suelen ignorar las gráficas con datos literales.
  const hasCharts = prepared.some((sheet) => sheet.charts.length > 0);
  if (hasCharts) {
    const dataSheetName = safeSheetName('DATOS GRAFICAS', used);
    prepared.push(buildChartDataSheet(prepared, dataSheetName));
  }

  const entries = [];
  const contentTypeOverrides = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
  ];
  const workbookSheets = [];
  const workbookRels = [];

  let chartNumber = 0;
  let tableNumber = 0;
  const usedTableNames = new Set();

  prepared.forEach((sheet, sheetIndex) => {
    const sheetId = sheetIndex + 1;
    const relId = `rId${sheetId}`;
    const state = sheet.hidden ? ' state="hidden"' : '';
    workbookSheets.push(`<sheet name="${xmlAttr(sheet.name)}" sheetId="${sheetId}" r:id="${relId}"${state}/>`);
    workbookRels.push(`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetId}.xml"/>`);
    contentTypeOverrides.push(`<Override PartName="/xl/worksheets/sheet${sheetId}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);

    const sheetRelEntries = [];
    let relCounter = 0;
    let drawingRel = '';
    if (sheet.charts.length) {
      const drawingId = sheetIndex + 1;
      relCounter += 1;
      drawingRel = `rId${relCounter}`;
      contentTypeOverrides.push(`<Override PartName="/xl/drawings/drawing${drawingId}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);

      const drawingRels = [];
      sheet.charts.forEach((chart) => {
        chartNumber += 1;
        chart.__index = chartNumber;
        const chartFile = `chart${chartNumber}.xml`;
        entries.push({ name: `xl/charts/${chartFile}`, data: chartXml(chart) });
        drawingRels.push(`<Relationship Id="rId${drawingRels.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/${chartFile}"/>`);
        contentTypeOverrides.push(`<Override PartName="/xl/charts/${chartFile}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      });

      entries.push({ name: `xl/drawings/drawing${drawingId}.xml`, data: drawingXml(sheet.charts) });
      entries.push({
        name: `xl/drawings/_rels/drawing${drawingId}.xml.rels`,
        data: `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRels.join('')}</Relationships>`,
      });
      sheetRelEntries.push(`<Relationship Id="${drawingRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingId}.xml"/>`);
    }

    const tableRels = [];
    sheet.tables.forEach((table) => {
      const sourceRow = sheet.rows ? sheet.rows[table.fromRow] : null;
      const sourceCells = Array.isArray(sourceRow) ? sourceRow : (sourceRow && sourceRow.cells) || [];
      const headers = sourceCells.map(plainCellValue).slice(table.fromCol, table.toCol + 1);
      if (!headers.length) return;

      tableNumber += 1;
      let base = String(table.name || `Tabla${tableNumber}`).replace(/[^A-Za-z0-9_]/g, '_');
      if (!/^[A-Za-z_]/.test(base)) base = `T_${base}`;
      let name = base;
      let suffix = 2;
      while (usedTableNames.has(name.toLowerCase())) {
        name = `${base}_${suffix}`;
        suffix += 1;
      }
      usedTableNames.add(name.toLowerCase());

      const tableFile = `table${tableNumber}.xml`;
      relCounter += 1;
      const tableRelId = `rId${relCounter}`;
      entries.push({
        name: `xl/tables/${tableFile}`,
        data: tableXml({ ...table, name, headers }, tableNumber),
      });
      contentTypeOverrides.push(`<Override PartName="/xl/tables/${tableFile}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`);
      sheetRelEntries.push(`<Relationship Id="${tableRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/${tableFile}"/>`);
      tableRels.push(tableRelId);
    });

    if (sheetRelEntries.length) {
      entries.push({
        name: `xl/worksheets/_rels/sheet${sheetId}.xml.rels`,
        data: `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRelEntries.join('')}</Relationships>`,
      });
    }

    entries.push({ name: `xl/worksheets/sheet${sheetId}.xml`, data: sheetXml(sheet, drawingRel, tableRels) });
  });

  const stylesRelId = `rId${prepared.length + 1}`;
  workbookRels.push(`<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`);

  entries.push({
    name: '[Content_Types].xml',
    data: `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${contentTypeOverrides.join('')}</Types>`,
  });
  entries.push({
    name: '_rels/.rels',
    data: `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  });
  entries.push({
    name: 'xl/workbook.xml',
    data: `${XML_HEADER}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews><sheets>${workbookSheets.join('')}</sheets></workbook>`,
  });
  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels.join('')}</Relationships>`,
  });
  entries.push({ name: 'xl/styles.xml', data: stylesXml() });

  return zip(entries);
}

module.exports = {
  buildWorkbook,
  STYLE_NAMES,
  columnName,
  dateSerial,
};
