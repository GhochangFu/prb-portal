// The 3 files of a recorded version for git (R1-108, owner answer Q3 (a)): plain links to the
// download (no next/link, so no prefetch of a file), who adds them to git, and the format command.
// A version with no test set has only the configuration.
import { Button, DetailCard } from '@prb/ui';
import type { ReactElement } from 'react';
import { VERSION_FILES, versionFileHref, versionFileName } from '../../lib/drive-view';
import { DRIVE_TEXT } from '../../lib/messages';
import '../drive-drafts/drive-drafts.css';

export function VersionFiles({
  driveCode,
  version,
  hasTestSet,
}: {
  driveCode: string;
  version: number;
  hasTestSet: boolean;
}): ReactElement {
  const files = hasTestSet ? VERSION_FILES : (['config'] as const);
  const config = `drives/${driveCode}/${versionFileName(String(version), 'config')}`;
  // The format check of the repository does not read the file of the candidates.
  const command = `pnpm exec prettier --write ${config}${hasTestSet ? ' drives/open-points.json' : ''}`;
  return (
    <DetailCard id="files" title={DRIVE_TEXT.filesHeading}>
      <ul className="rb-console-buttons">
        {files.map((file) => (
          <li key={file}>
            <Button variant="secondary" href={versionFileHref(driveCode, version, file)}>
              {DRIVE_TEXT.downloadFile(versionFileName(String(version), file))}
            </Button>
          </li>
        ))}
      </ul>
      <p>{DRIVE_TEXT.filesGit}</p>
      {hasTestSet ? <p>{DRIVE_TEXT.filesOpenPoints}</p> : null}
      <p>{DRIVE_TEXT.filesFormat}</p>
      <p className="draft-values">
        <code>{command}</code>
      </p>
    </DetailCard>
  );
}
