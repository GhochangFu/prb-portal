'use client';
// 1 screen of the guide (R1-144): the picture with its marks, the buttons and the text of each field.
// The HTML of the server has the picture, all the marks and all the texts, and no button. After the
// start of the script, the marks of the screen in the middle of the window play 1 time. With
// `prefers-reduced-motion` nothing plays and there is no pointer: Previous and Next only change the
// marked field.
import { Button, formatNumber, type Lang, t } from '@prb/ui';
import {
  type ReactElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import {
  FIRST_FIELD,
  fieldMs,
  moveBy,
  nextInTime,
  playFrom,
  type PlayerPosition,
} from '../../lib/guide-player';
import type { ViewField, ViewStep } from '../../lib/guide-view';
import { useHydrated } from '../../lib/use-hydrated';
import { useGuidePlayer } from './GuidePlayer';
import { GuideText } from './GuideText';
import { Shot } from './Shot';

const REDUCED = '(prefers-reduced-motion: reduce)';

function subscribeToMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(REDUCED).matches,
    () => true,
  );
}

/** Tells when the element is in the middle of the window: 1 screen at a time. */
function useInMiddle(
  ref: RefObject<HTMLElement | null>,
  id: string,
  tell: (id: string, value: boolean) => void,
): void {
  useEffect(() => {
    const element = ref.current;
    if (element === null) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (last !== undefined) tell(id, last.isIntersecting);
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref, id, tell]);
}

function spokenText({ label, action, note }: ViewField): string {
  return [label.text, action.text, note?.text ?? ''].join(' ');
}

function FieldText({ lang, field }: { lang: Lang; field: ViewField }): ReactElement {
  const { label, help, action, note } = field;
  return (
    <>
      <strong>
        <GuideText value={label} />
      </strong>
      <p>
        <GuideText value={action} />
      </p>
      {note === undefined ? null : (
        <p>
          <GuideText value={note} />
        </p>
      )}
      {help === undefined ? null : (
        <p className="rb-guide-help">
          {t(lang, 'guide.onPage')} <GuideText value={help} />
        </p>
      )}
    </>
  );
}

export function StepPlayer({ lang, step }: { lang: Lang; step: ViewStep }): ReactElement {
  const { id, title, shots, fields } = step;
  const count = fields.length;
  const ref = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const reduced = useReducedMotion();
  const { current, paused, inView, play, pause } = useGuidePlayer();
  const [position, setPosition] = useState<PlayerPosition>(FIRST_FIELD);
  /** The visitor chose the field: a screen reader then says its text. */
  const [chosen, setChosen] = useState(false);
  useInMiddle(ref, id, inView);

  const active = hydrated && count > 0;
  const marked = active && !(reduced && !chosen) ? position.index : null;
  const playing = active && !reduced && current === id && !paused && !position.ended;
  const field = fields[position.index];
  const waitMs = field === undefined ? 0 : fieldMs(spokenText(field));
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => {
      setPosition((last) => nextInTime(last, count));
    }, waitMs);
    return () => {
      clearTimeout(timer);
    };
  }, [playing, waitMs, position, count]);

  const move = (by: 1 | -1) => (): void => {
    pause();
    setChosen(true);
    setPosition((last) => moveBy(last, count, by));
  };
  const number = (n: number): string => formatNumber(n, lang);
  return (
    <div className="rb-guide-screen" ref={ref}>
      <div className="rb-guide-view">
        {active && field !== undefined ? (
          <div className="rb-guide-bar">
            <div
              className="rb-guide-buttons"
              role="group"
              aria-label={`${t(lang, 'guide.controls')}: ${title.text}`}
            >
              <Button
                variant="secondary"
                size="sm"
                inactive={position.index === 0}
                onClick={move(-1)}
              >
                {t(lang, 'guide.previous')}
              </Button>
              {reduced ? null : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setChosen(false);
                    if (playing) {
                      pause();
                      return;
                    }
                    setPosition((last) => playFrom(last, count));
                    play(id);
                  }}
                >
                  {t(lang, playing ? 'guide.pause' : position.ended ? 'guide.again' : 'guide.play')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                inactive={position.index === count - 1}
                onClick={move(1)}
              >
                {t(lang, 'guide.next')}
              </Button>
            </div>
            <p className="rb-guide-now" aria-live={chosen ? 'polite' : 'off'}>
              {t(lang, 'guide.field', { n: number(position.index + 1), total: number(count) })}{' '}
              <strong>
                <GuideText value={field.label} />
              </strong>{' '}
              <GuideText value={field.action} />
            </p>
          </div>
        ) : null}
        {shots.map((shot) => (
          <Shot
            key={shot.screen}
            shot={shot}
            alt={title}
            altBefore={t(lang, 'guide.picture')}
            numbers={fields.map((_, index) => number(index + 1))}
            marked={marked}
            pointer={active && !reduced}
          />
        ))}
      </div>
      {count === 0 ? null : (
        <ol className="rb-guide-fields">
          {fields.map((item, index) => (
            <li key={item.id} aria-current={marked === index ? 'step' : undefined}>
              <span className="rb-guide-no" aria-hidden="true">
                {number(index + 1)}
              </span>
              <div>
                <FieldText lang={lang} field={item} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
