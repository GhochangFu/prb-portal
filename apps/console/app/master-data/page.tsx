// The master data (R1-107): the links to the 5 area lists, and the file of the loader. The page
// reads the state list 1 time: with no active row IN-WB the tables were not loaded, so there is no
// export (the admin group refuses it) and a notice says what to do. proxy.ts checked the session and
// master.read; the admin group checks each call again.
import { Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { MasterExportLink } from '../../components/master-data/MasterExportLink';
import { MasterNotice } from '../../components/master-data/MasterNotice';
import { MasterUnavailable } from '../../components/master-data/MasterUnavailable';
import { getMasterRows } from '../../lib/admin-api.server';
import { pageCall } from '../../lib/drive-page.server';
import { masterValue } from '../../lib/master-page.server';
import { MASTER_LIST_KEYS, MASTER_LIST_META, readMasterNotice } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import type { SearchParams } from '../../lib/search-params';

export const metadata: Metadata = { title: MASTER_TEXT.title };

const PAGE = '/master-data';
const WEST_BENGAL = 'IN-WB';

export default async function MasterDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const notice = readMasterNotice((await searchParams).notice)?.notice;
  const call = await pageCall(PAGE);
  const loaded = await getMasterRows(
    'states',
    { q: WEST_BENGAL, parent: '', active: 'true', cursor: '' },
    call,
  );
  const states = loaded.status === 'bad_request' ? undefined : masterValue(loaded, PAGE);
  const ready = states?.items.some((row) => row.code === WEST_BENGAL);
  return (
    <>
      <PageStrip title={MASTER_TEXT.heading} lead={MASTER_TEXT.lead} />
      {notice === undefined ? null : <MasterNotice notice={notice} />}
      {ready === undefined ? <MasterUnavailable requestId={call.forward.requestId} /> : null}
      {ready === false && notice !== 'load-first' ? (
        <Notice tone="warning">{MASTER_TEXT.notices['load-first']}</Notice>
      ) : null}
      <h2>{MASTER_TEXT.listsHeading}</h2>
      <nav aria-label={MASTER_TEXT.listsHeading}>
        <ul className="rb-console-links">
          {MASTER_LIST_KEYS.map((key) => (
            <li key={key}>
              <a href={`${PAGE}/${key}`}>{MASTER_LIST_META[key].label}</a>
            </li>
          ))}
        </ul>
      </nav>
      {ready === true ? (
        <section aria-labelledby="file">
          <h2 id="file">{MASTER_TEXT.exportHeading}</h2>
          <p>{MASTER_TEXT.exportRule}</p>
          <div className="rb-actions">
            <MasterExportLink />
          </div>
        </section>
      ) : null}
    </>
  );
}
