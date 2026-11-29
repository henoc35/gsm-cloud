import { CinetPayProvider } from './cinetpay.js';
import { FakeProvider } from './fake.js';
import { PaddleProvider } from './paddle.js';
import { PaystackProvider } from './paystack.js';
import { PolarProvider } from './polar.js';
import type { FetchFn, PaymentProvider, ProviderName } from './types.js';

export type Providers = Partial<Record<ProviderName, PaymentProvider>>;

/** Every adapter is built; whether it may be used depends on its environment variables and on the settings. */
export function buildProviders(opts: { env?: NodeJS.ProcessEnv; fetch?: FetchFn; fake: boolean }): Providers {
  const env = opts.env ?? process.env;
  const f = opts.fetch ?? fetch;
  const p: Providers = {
    polar: new PolarProvider(env, f),
    paddle: new PaddleProvider(env, f),
    paystack: new PaystackProvider(env, f),
    cinetpay: new CinetPayProvider(env, f),
  };
  if (opts.fake) p.fake = new FakeProvider();
  return p;
}

export * from './types.js';
