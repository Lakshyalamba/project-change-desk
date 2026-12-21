import { readFileSync } from 'node:fs'
import { transaction } from './db.js'
import { demoOrganisations } from './demo-organisations.js'

export const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

export async function seedOrganisations(db) {
  await transaction(db, async (client) => {
    for (const { id, name, brandColor, projects } of demoOrganisations) {
      await client.query(
        'INSERT INTO organisations (id, name, brand_color) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING',
        [id, name, brandColor],
      )
      for (const project of projects) {
        await client.query(
          'INSERT INTO projects (id, organisation_id, name, code) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
          [project.id, id, project.name, project.code],
        )
      }
    }
  })
}
