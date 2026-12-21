export function readProductionOrigin(env = process.env) {
  const vercelHost = env.VERCEL_ENV === 'production'
    ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
    : env.VERCEL_URL
  const address = env.APP_ORIGIN?.trim() || (vercelHost ? `https://${vercelHost}` : '')
  const url = URL.parse(address)
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Set APP_ORIGIN to the public HTTPS origin or enable Vercel system environment variables.')
  }
  return url.origin
}
