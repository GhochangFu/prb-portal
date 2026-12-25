// The pino logger of the recorder: the logger of @prb/http/logger, with the same redaction (1 rule
// for all loggers, R1-40). A line has only IDs, the drive code, the version and codes: no text of a
// configuration, no reason, no URL and no message of the driver (design §16).
import type { RecorderLog } from '@prb/drive-config/recorder';
import { createLogger } from '@prb/http/logger';
import type { DestinationStream, Logger } from 'pino';
import type { RecorderConfig } from './config.js';

export function createRecorderLogger(
  config: Pick<RecorderConfig, 'logLevel'>,
  stream?: DestinationStream,
): Logger {
  return createLogger({ logLevel: config.logLevel, base: { service: 'recorder' } }, stream);
}

// Writes the lines of the package with their level. The event is also the text of the line.
export function recorderLog(logger: Logger): RecorderLog {
  return ({ level, ...fields }) => {
    logger[level](fields, fields.event);
  };
}
