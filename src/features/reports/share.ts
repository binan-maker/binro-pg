import { Platform, Share } from 'react-native';

import {
  type NativeShareAdapter,
  shareOrDownloadReportCsvWithRuntime,
} from './share-core';
import type { ReportCsvBuildOutcome, ReportShareOutcome } from './types';

export type { NativeShareAdapter };

const DEFAULT_NATIVE_SHARE_ADAPTER: NativeShareAdapter = {
  share: ({ title, message }) => Share.share({ title, message }),
  sharedAction: Share.sharedAction,
  dismissedAction: Share.dismissedAction,
};

export async function shareOrDownloadReportCsv(params: {
  outcome: ReportCsvBuildOutcome;
  platformOs?: string;
  shareAdapter?: NativeShareAdapter;
  webDownloadFn?: (fileName: string, csvContent: string) => boolean;
}): Promise<ReportShareOutcome> {
  return shareOrDownloadReportCsvWithRuntime({
    outcome: params.outcome,
    platformOs: params.platformOs ?? Platform.OS,
    shareAdapter: params.shareAdapter ?? DEFAULT_NATIVE_SHARE_ADAPTER,
    webDownloadFn: params.webDownloadFn,
  });
}
