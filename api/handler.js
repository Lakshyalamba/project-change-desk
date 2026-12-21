import { createApp } from '../server/app.js'
import { openDatabase } from '../server/db.js'
import { readProductionOrigin } from '../server/origin.js'

export function forwardToExpress(app, req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/api/handler' || url.pathname === '/api/handler.js') {
    const route = url.searchParams.get('__pcd_route')
    if (route === '/healthz' || /^\/api(?:\/[a-z0-9_-]+)*\/?$/i.test(route ?? '')) {
      req.url = route
    }
  }
  return app(req, res)
}

let app

export default function handler(req, res) {
  if (!app) {
    const hosted = process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development'
    const productionOrigin = hosted || process.env.NODE_ENV === 'production' ? readProductionOrigin() : undefined
    app = createApp(openDatabase(), { productionOrigin, port: 3000 })
  }
  return forwardToExpress(app, req, res)
}
