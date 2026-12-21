// The same seed and application routes serve every organisation in this list.
export const demoOrganisations = [
  {
    id: 'alpha',
    name: 'Alpha',
    brandColor: '#3159ad',
    projects: [{ id: 'cedar', name: 'Cedar Heights', code: 'CH-001' }],
    accounts: [
      { username: 'alpha-designer', name: 'Alpha Designer', role: 'designer', passwordKey: 'ALPHA_DESIGNER_PASSWORD' },
      { username: 'alpha-reviewer', name: 'Alpha Reviewer', role: 'reviewer', passwordKey: 'ALPHA_REVIEWER_PASSWORD' },
      { username: 'alpha-marketing', name: 'Alpha Marketing', role: 'marketing', passwordKey: 'ALPHA_MARKETING_PASSWORD' },
    ],
  },
  {
    id: 'beta',
    name: 'Beta',
    brandColor: '#60428f',
    projects: [{ id: 'maple', name: 'Maple Court', code: 'MC-001' }],
    accounts: [
      { username: 'beta-reviewer', name: 'Beta Reviewer', role: 'reviewer', passwordKey: 'BETA_REVIEWER_PASSWORD' },
    ],
  },
]
