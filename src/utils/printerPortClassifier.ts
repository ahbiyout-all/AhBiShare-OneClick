import type { SharedPrinterInfo } from '@/types/share';

export type PrinterPortCategory =
  | 'local'
  | 'wsd'
  | 'tcpip'
  | 'connection'
  | 'virtual'
  | 'other';

export interface PrinterPortClassification {
  category: PrinterPortCategory;
  label: string;
  badgeClass: string;
  sharingRecommended: boolean;
  isDirectNetwork: boolean;
  isVirtual: boolean;
  isConnection: boolean;
  sortOrder: number;
  guidance: string;
}

export const PRINTER_PORT_LOCAL_RE =
  /^(?:USB\d*|LPT\d*:?|COM\d*:?|DOT4[_-]?\d*|PRN:?|IEEE1394|1394|PAR\d*)$/i;

export const PRINTER_PORT_WSD_RE =
  /^(?:WSD(?:[-_:\s].*)?|urn:uuid:.*|.*wsd\s*print.*)$/i;

export const PRINTER_PORT_TCPIP_RE =
  /^(?:IP_\d{1,3}(?:\.\d{1,3}){3}.*|\d{1,3}(?:\.\d{1,3}){3}(?:[_:\-\s].*)?|TCP(?:IP)?[-_:\s].*|https?:\/\/.*|ipps?:\/\/.*|lpr:.*|socket:.*|cnbjnp_.*|br[nw][0-9a-f]{6,}.*|sec[0-9a-f]{8,}.*|.*(?:tcp\/ip|ipp|jetdirect|bonjour|mdns|dnssd).*)$/i;

export const PRINTER_PORT_VIRTUAL_RE =
  /^(?:PORTPROMPT:?|FILE:?|NUL:?|XPSPort:?|SHRFAX:?|PDF.*|ADOBE.*|ONENOTE.*|FOXIT.*|ALPDF.*|EZPDF.*|HANCOM.*|BULLZIP.*|CUTEPDF.*|DOPDF.*|PDFCREATOR.*|ANYDESK.*|TEAMVIEWER.*|MICROSOFT.*PDF.*|MICROSOFT.*XPS.*)$/i;

export const PRINTER_VIRTUAL_NAME_RE =
  /(?:microsoft print to pdf|microsoft xps document writer|send to onenote|onenote\s*\(desktop\)|^fax$|팩스|adobe pdf|foxit.*pdf|hancom pdf|alpdf|ezpdf|pdfcreator|cutepdf|anydesk printer|teamviewer printer)/i;

const PORT_SORT_ORDER: Record<PrinterPortCategory, number> = {
  local: 0,
  other: 1,
  wsd: 2,
  tcpip: 3,
  connection: 4,
  virtual: 5,
};

const PORT_BADGE_CLASSES: Record<PrinterPortCategory, string> = {
  local:
    'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  wsd:
    'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  tcpip:
    'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  connection:
    'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  virtual:
    'border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300',
  other:
    'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
};

export function classifyPrinterPort(
  printer: Pick<SharedPrinterInfo, 'name' | 'portName' | 'driverName' | 'isNetworkConnection'>,
  tx: (ko: string, en: string) => string
): PrinterPortClassification {
  const name = String(printer.name || '').trim();
  const port = String(printer.portName || '').trim();
  const driver = String(printer.driverName || '').trim();

  let category: PrinterPortCategory = 'other';

  if (printer.isNetworkConnection || name.startsWith('\\\\') || port.startsWith('\\\\')) {
    category = 'connection';
  } else if (port && PRINTER_PORT_LOCAL_RE.test(port)) {
    category = 'local';
  } else if (
    (port && PRINTER_PORT_VIRTUAL_RE.test(port)) ||
    PRINTER_VIRTUAL_NAME_RE.test(name) ||
    PRINTER_VIRTUAL_NAME_RE.test(driver)
  ) {
    category = 'virtual';
  } else if (port && PRINTER_PORT_WSD_RE.test(port)) {
    category = 'wsd';
  } else if (port && PRINTER_PORT_TCPIP_RE.test(port)) {
    category = 'tcpip';
  } else {
    category = 'other';
  }

  let label = tx('기타 포트', 'Other Port');
  let guidance = tx(
    '포트 유형을 자동 판별하지 못했습니다. USB/로컬 연결 프린터일 때만 공유를 켜세요.',
    'Port type could not be auto-detected. Only share if this is a local physical printer.'
  );

  switch (category) {
    case 'local':
      label = port.toUpperCase().startsWith('LPT')
        ? tx('LPT/로컬', 'LPT/Local')
        : tx('USB/로컬', 'USB/Local');
      guidance = tx(
        '이 PC에 직접 연결된 로컬 프린터입니다. 다른 PC와 쓰려면 공유를 개방하세요.',
        'Directly attached local printer. Share it so other PCs can print.'
      );
      break;
    case 'wsd':
      label = 'WSD';
      guidance = tx(
        '네트워크 직접 연결 장치(WSD) — 공유 불필요. 각 PC에서 고정 IP(Standard TCP/IP)로 직접 추가하는 것이 안정적입니다.',
        'Direct network printer (WSD) — sharing not needed. Adding directly by static IP (Standard TCP/IP) is more reliable.'
      );
      break;
    case 'tcpip':
      label = tx('IP (TCP/IP)', 'IP (TCP/IP)');
      guidance = tx(
        '네트워크 직접 연결 장치(IP) — 공유 불필요. 다른 PC에서도 해당 프린터 IP로 직접 추가하는 것이 가장 안정적입니다.',
        'Direct network printer (IP) — sharing not needed. Adding directly by printer IP on each PC is most reliable.'
      );
      break;
    case 'connection':
      label = tx('원격 공유 연결', 'Remote Share');
      guidance = tx(
        '이미 다른 PC에서 공유받아 연결된 프린터입니다. 재공유할 필요가 없습니다.',
        'Already connected from another PC. No need to re-share.'
      );
      break;
    case 'virtual':
      label = tx('가상 프린터', 'Virtual');
      guidance = tx(
        'PDF·XPS·OneNote·팩스 등 파일 출력용 가상 프린터는 공유 대상이 아닙니다.',
        'Virtual document/fax printers (PDF, XPS, OneNote, Fax) should not be shared.'
      );
      break;
    default:
      break;
  }

  return {
    category,
    label,
    badgeClass: PORT_BADGE_CLASSES[category],
    sharingRecommended: category === 'local',
    isDirectNetwork: category === 'wsd' || category === 'tcpip',
    isVirtual: category === 'virtual',
    isConnection: category === 'connection',
    sortOrder: PORT_SORT_ORDER[category],
    guidance,
  };
}
