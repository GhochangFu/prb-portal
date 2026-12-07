// The images under test. IMAGES lists the apps (default: all 5). The image name is
// `${IMAGE_REPO}-<app>:${IMAGE_TAG}` (default `prb-portal-<app>:local`).
const ALL_APPS = ['api', 'otp', 'worker', 'portal', 'console'] as const;

export function imageApps(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.IMAGES ?? ALL_APPS.join(','))
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
}

export function image(app: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${env.IMAGE_REPO ?? 'prb-portal'}-${app}:${env.IMAGE_TAG ?? 'local'}`;
}
