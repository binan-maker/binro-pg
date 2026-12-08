import type { ReportCsvBuildOutcome, ReportShareOutcome } from './types';

export interface NativeShareAdapter {
  share: (content: { title?: string; message: string }) => Promise<{
    action: string;
  }>;
  sharedAction: string;
  dismissedAction: string;
}

function tryWebCsvDownload(fileName: string, csvContent: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  try {
    const blob = new Blob([`\uFEFF${csvContent}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
    return true;
  } catch {
    return false;
  }
}

export async function shareOrDownloadReportCsvWithRuntime(params: {
  outcome: ReportCsvBuildOutcome;
  platformOs: string;
  shareAdapter?: NativeShareAdapter | null;
  webDownloadFn?: (fileName: string, csvContent: string) => boolean;
}): Promise<ReportShareOutcome> {
  const { outcome, platformOs } = params;
  if (!outcome.ok) {
    return {
      ok: false,
      status: 'blocked',
      message: outcome.message,
    };
  }

  if (platformOs === 'web') {
    const download = params.webDownloadFn ?? tryWebCsvDownload;
    const downloaded = download(outcome.fileName, outcome.csvContent);
    if (downloaded) {
      return {
        ok: true,
        method: 'web_download',
        message: `Downloaded ${outcome.fileName} (${outcome.rowCount} row${outcome.rowCount === 1 ? '' : 's'}).`,
      };
    }
    return {
      ok: false,
      status: 'unavailable',
      message:
        'Browser file download is unavailable here. Use the CSV preview below to copy the report.',
    };
  }

  const adapter = params.shareAdapter;
  if (!adapter) {
    return {
      ok: false,
      status: 'unavailable',
      message:
        'Native sharing is unavailable on this device. Use the CSV preview below as an alternative.',
    };
  }

  try {
    const result = await adapter.share({
      title: outcome.title,
      message: outcome.csvContent,
    });

    if (result.action === adapter.dismissedAction) {
      return {
        ok: false,
        status: 'dismissed',
        message:
          'Share dialog was closed before completing. No report was shared.',
      };
    }

    if (result.action === adapter.sharedAction) {
      return {
        ok: true,
        method: 'native_share',
        message: `Shared ${outcome.title} CSV (${outcome.rowCount} row${outcome.rowCount === 1 ? '' : 's'}) via system share sheet.`,
      };
    }

    return {
      ok: false,
      status: 'unavailable',
      message:
        'Sharing completion could not be verified. Use the CSV preview below to review or copy the report.',
    };
  } catch {
    return {
      ok: false,
      status: 'failed',
      message:
        'Unable to open the device share sheet right now. Use the CSV preview below as an alternative.',
    };
  }
}
