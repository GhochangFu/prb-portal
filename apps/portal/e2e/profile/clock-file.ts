// The write of the test clock (the file `clock`, planner decision P13 of R1-13).
import { writeFile } from 'node:fs/promises';

export async function writeClockFile(file: string, text: string): Promise<void> {
  await writeFile(file, text);
}
