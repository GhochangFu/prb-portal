// The posts of a configuration draft (R1-108): 1 fieldset for each post, never a table of inputs.
// The hidden `from` is the index of the row in the stored list. Each button also saves the typed
// rows. "Save" is the first submit button, because the Enter key uses the first one.
import { Button, Icon, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { POST_ROWS_MAX, type DraftBasic } from '../../lib/draft-view';
import { rowLabel } from './rowLabel';
import type { DraftFormParts } from './DraftForm';

export function PostRows({
  posts,
  errorOf,
  submitted,
}: DraftFormParts & { posts: DraftBasic['posts'] }): ReactElement {
  // An error of the whole list: too many posts.
  const listError = errorOf('posts');
  return (
    <>
      <input type="hidden" name="rows" value={String(posts.length)} />
      {listError === undefined ? null : (
        <div className="draft-list-error">
          <p className="rb-error-msg" id="posts-error">
            <Icon name="alert" />
            {listError}
          </p>
        </div>
      )}
      {posts.length === 0 ? <p>{DRAFT_TEXT.noPosts}</p> : null}
      {posts.map((post, index) => {
        const field = (name: 'code' | 'total' | 'nameEn' | 'nameBn') => {
          const id = `post-${String(index)}-${name}`;
          return {
            id,
            name: id,
            label: rowLabel(DRAFT_TEXT.postLabels[name]),
            error: errorOf(id),
            autoComplete: 'off',
            required: true,
          };
        };
        return (
          <fieldset key={index} className="rb-fieldset draft-row">
            <legend className="rb-legend">{DRAFT_TEXT.postLegend(index + 1)}</legend>
            <input type="hidden" name={`post-${String(index)}-from`} value={String(index)} />
            <div className="rb-grid-2">
              <TextField {...field('code')} defaultValue={post.code} spellCheck={false} />
              <TextField
                {...field('total')}
                defaultValue={post.total === null ? '' : String(post.total)}
                inputMode="numeric"
              />
              <TextField {...field('nameEn')} defaultValue={post.nameEn} />
              <TextField {...field('nameBn')} defaultValue={post.nameBn} inputLang="bn" />
            </div>
          </fieldset>
        );
      })}
      <div className="rb-actions">
        {posts.length === 0 ? null : (
          <Button type="submit" variant="primary" name="step" value="save" inactive={submitted}>
            {DRAFT_TEXT.savePosts}
          </Button>
        )}
        {posts.length >= POST_ROWS_MAX ? null : (
          <Button
            type="submit"
            variant="secondary"
            name="step"
            value="add-row"
            inactive={submitted}
          >
            {DRAFT_TEXT.addPost}
          </Button>
        )}
      </div>
      {posts.length === 0 ? null : (
        <div className="draft-remove">
          <p className="rb-hint">{DRAFT_TEXT.postStepsHelp}</p>
          <div className="rb-actions">
            {posts.map((_, index) => (
              <Button
                key={index}
                type="submit"
                variant="tertiary"
                size="sm"
                name="step"
                value={`remove-${String(index)}`}
                inactive={submitted}
              >
                {DRAFT_TEXT.removePost(index + 1)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
