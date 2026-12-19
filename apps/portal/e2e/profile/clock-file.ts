// The write of the test clock (the file `clock`, planner decision P13 of R1-13). An empty clock file
// gives the real time. A write in place empties the file before it writes the text: a request in
// that moment sees the real year, and a test session of 2024 ends (401 in place of 409,
// TC-R1-60-71). So the text goes to a second file, and the rename puts it in place in 1 step.
import { rename, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

// Windows refuses the rename while another process reads the file: try again for a short time.
const TRIES = 20;
const WAIT_MS = 10;

export async function writeClockFile(file: string, text: string): Promise<void> {
  const next = `${file}.next`;
  await writeFile(next, text);
  for (let left = TRIES; ; left -= 1) {
    try {
      await rename(next, file);
      return;
    } catch (error) {
      if (left <= 1) throw error;
      await wait(WAIT_MS);
    }
  }
}
