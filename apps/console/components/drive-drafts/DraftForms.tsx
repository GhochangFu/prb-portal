'use client';
// The 5 forms of the basic data of a configuration draft (R1-108): the names, the dates, the edit
// window, the posts and the fees. The ID of an input is the name of its field, so the link of an
// error goes to it. The loader judges the values, not the browser (decision P14).
import { Button, ChoiceGroup, DateOfBirth, FormGrid, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { fieldLabel, type DraftBasic } from '../../lib/draft-view';
import { DateTimeField } from './DateTimeField';
import { DraftForm, type DraftFormFrame } from './DraftForm';
import './drive-drafts.css';
import { FeeAmounts } from './FeeAmounts';
import { PostRows } from './PostRows';

const AGE_DATE = 'dates-ageReferenceDate';

// The 3 parts of a stored date. Another text is in the year, so that the person sees it.
function dateParts(stored: string): { day: string; month: string; year: string } {
  const [year = '', month, day, ...rest] = stored.split('-');
  return month === undefined || day === undefined || rest.length > 0
    ? { day: '', month: '', year: stored }
    : { day, month, year };
}

function SaveButton({ label, submitted }: { label: string; submitted: boolean }): ReactElement {
  return (
    <div className="rb-actions">
      <Button type="submit" variant="primary" inactive={submitted}>
        {label}
      </Button>
    </div>
  );
}

export function DraftForms({
  frame,
  basic,
}: {
  frame: DraftFormFrame;
  basic: DraftBasic;
}): ReactElement {
  const window = basic.editWindow;
  return (
    <div className="rb-stack-panels draft-forms">
      <p className="draft-help">{DRAFT_TEXT.formsHelp}</p>
      <DraftForm frame={frame} action="names" heading={DRAFT_TEXT.namesHeading}>
        {({ errorOf, submitted }) => {
          const field = (id: string) => ({
            id,
            name: id,
            label: fieldLabel(id),
            error: errorOf(id),
            autoComplete: 'off',
            required: true,
          });
          return (
            <>
              <TextField {...field('names-nameEn')} defaultValue={basic.names.en} />
              <TextField {...field('names-nameBn')} defaultValue={basic.names.bn} inputLang="bn" />
              <TextField
                {...field('names-advertisementNo')}
                defaultValue={basic.advertisementNo}
                spellCheck={false}
              />
              <SaveButton label={DRAFT_TEXT.saveNames} submitted={submitted} />
            </>
          );
        }}
      </DraftForm>
      <DraftForm
        frame={frame}
        action="dates"
        heading={DRAFT_TEXT.datesHeading}
        help={DRAFT_TEXT.datesHelp}
      >
        {({ errorOf, submitted }) => (
          <>
            <DateTimeField
              id="dates-opensAt"
              stored={basic.opensAt}
              error={errorOf('dates-opensAt')}
            />
            <DateTimeField
              id="dates-closesAt"
              stored={basic.closesAt}
              error={errorOf('dates-closesAt')}
            />
            <DateOfBirth
              id={AGE_DATE}
              name={AGE_DATE}
              legend={fieldLabel(AGE_DATE)}
              error={errorOf(`${AGE_DATE}-day`)}
              autoComplete="off"
              defaultValue={dateParts(basic.ageReferenceDate)}
              required
            />
            <SaveButton label={DRAFT_TEXT.saveDates} submitted={submitted} />
          </>
        )}
      </DraftForm>
      <DraftForm frame={frame} action="edit-window" heading={DRAFT_TEXT.editWindowHeading}>
        {({ errorOf, submitted }) => (
          <>
            <ChoiceGroup
              type="radio"
              name="edit-window-enabled"
              legend={fieldLabel('edit-window-enabled')}
              hint={DRAFT_TEXT.editWindowHint}
              inline
              required
              options={[
                { value: 'true', label: DRAFT_TEXT.yes },
                { value: 'false', label: DRAFT_TEXT.no },
              ]}
              defaultValues={[String(window !== null)]}
            />
            <div className="draft-window">
              <FormGrid>
                <DateTimeField
                  id="edit-window-opensAt"
                  stored={window?.opensAt ?? ''}
                  error={errorOf('edit-window-opensAt')}
                />
                <DateTimeField
                  id="edit-window-closesAt"
                  stored={window?.closesAt ?? ''}
                  error={errorOf('edit-window-closesAt')}
                />
                <TextField
                  id="edit-window-maxEdits"
                  name="edit-window-maxEdits"
                  label={fieldLabel('edit-window-maxEdits')}
                  hint={DRAFT_TEXT.maxEditsHint}
                  error={errorOf('edit-window-maxEdits')}
                  width="xs"
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={window?.maxEdits == null ? '' : String(window.maxEdits)}
                  required
                />
              </FormGrid>{' '}
            </div>
            <SaveButton label={DRAFT_TEXT.saveEditWindow} submitted={submitted} />
          </>
        )}
      </DraftForm>
      <DraftForm
        frame={frame}
        action="posts"
        heading={DRAFT_TEXT.postsHeading}
        help={DRAFT_TEXT.postsHelp}
      >
        {(parts) => <PostRows posts={basic.posts} {...parts} />}
      </DraftForm>
      <DraftForm
        frame={frame}
        action="fees"
        heading={DRAFT_TEXT.feesHeading}
        help={DRAFT_TEXT.feesHelp}
      >
        {({ errorOf, submitted }) => (
          <>
            <FeeAmounts basic={basic} errorOf={errorOf} />
            <SaveButton label={DRAFT_TEXT.saveFees} submitted={submitted} />
          </>
        )}
      </DraftForm>
    </div>
  );
}
