import type { Config } from './config.js';
import type { Db } from './db/index.js';
import type { Providers } from './providers/index.js';
import type { Mailer } from './services/mail.js';

export interface Ctx {
  db: Db;
  cfg: Config;
  mailer: Mailer;
  providers: Providers;
  /** Clock (tests move it to exercise billing periods and expiries). */
  now: () => Date;
}
