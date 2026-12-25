import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/*.test.ts'],
    unstubEnvs: true,
    unstubGlobals: true,
    // The tests use no key and no live service, whatever is set in your shell.
    env: { FOLLOW_UP_MODEL: '', SENDER_NAME: '', QUIET_DAYS: '', TWENTY_API_URL: '', MASTRA_TELEMETRY_DISABLED: '1' },
  },
});
