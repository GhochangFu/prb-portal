'use client';
// The state that the screens of the guide share (R1-144): the screen that plays, and the pause of the
// visitor. A pause is for all the screens, until the visitor presses Play.
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

interface GuidePlayerState {
  /** The step in view, or the step where the visitor pressed Play. */
  current: string | null;
  paused: boolean;
  /** The step came into view (`true`) or went out of it. */
  inView: (id: string, value: boolean) => void;
  play: (id: string) => void;
  pause: () => void;
}

const Context = createContext<GuidePlayerState | null>(null);

export function useGuidePlayer(): GuidePlayerState {
  const state = useContext(Context);
  if (state === null) throw new Error('StepPlayer needs GuidePlayer');
  return state;
}

export function GuidePlayer({ children }: { children: ReactNode }): ReactElement {
  const [current, setCurrent] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const inView = useCallback((id: string, value: boolean) => {
    setCurrent((last) => (value ? id : last === id ? null : last));
  }, []);
  const play = useCallback((id: string) => {
    setCurrent(id);
    setPaused(false);
  }, []);
  const pause = useCallback(() => {
    setPaused(true);
  }, []);
  const state = useMemo(
    () => ({ current, paused, inView, play, pause }),
    [current, paused, inView, play, pause],
  );
  return <Context value={state}>{children}</Context>;
}
