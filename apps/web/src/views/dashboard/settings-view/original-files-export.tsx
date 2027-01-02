import { useOriginalFilesSummaryQuery } from '@/api/user';
import { UserAPI } from '@/api/user/user.api';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { shareFile } from '@/utils/share-file';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { SettingsRow } from './settings-section';

const number = (value: number) =>
  new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(
    value,
  );

/**
 * Every file the user's activities were imported from, as one archive. Shown
 * only to who has some: most instances keep none.
 */
export function OriginalFilesExport() {
  const { data: files } = useOriginalFilesSummaryQuery();
  const [isExporting, setIsExporting] = useState(false);
  // The apps hold the archive in memory and encode it to share it: past this
  // size the phone closes them, and the web app is the way
  if (!files?.count || (isCapacitor() && files.size > 100 * 1024 * 1024))
    return null;

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const archive = await UserAPI.exportOriginalFiles();
      // Out of room, as a private window of Chrome is from 2 GB, the browser
      // hands over an empty file rather than an error
      if (!archive.size) throw new Error('Empty archive');
      const name = `openathlete-original-files-${new Date().toISOString().slice(0, 10)}.zip`;
      // The web view of the apps has no download folder
      if (isCapacitor()) {
        await shareFile(new File([archive], name, { type: archive.type }), {
          title: name,
        });
      } else {
        downloadFile(name, archive);
      }
    } catch {
      toast.error(m.data_export_failed());
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <SettingsRow
      stacked
      title={m.original_files_export_title()}
      description={m.original_files_export_description({
        count: number(files.count),
        size: m.migration_megabytes({ size: number(files.size / 1024 / 1024) }),
      })}
    >
      <Button variant="outline" onClick={handleExport} disabled={isExporting}>
        <Download className="size-4" />
        {isExporting
          ? m.data_export_preparing()
          : m.original_files_export_download()}
      </Button>
    </SettingsRow>
  );
}
