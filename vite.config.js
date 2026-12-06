import { defineConfig } from 'vite'
import { studentGroupSummaryPlugin } from './scripts/student-group-summary.mjs'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Send only counts to the homepage, keeping full profiles and news lazy-loaded.
function homeCommunityCounts() {
  const moduleId = 'virtual:home-community-counts'
  const resolvedId = `\0${moduleId}`
  const eventsId = 'virtual:home-event-summary'
  const categories = ['heroes', 'user-groups', 'cloud-clubs', 'kiro-ambassadors', 'aws-ambassadors', 'golden-jackets']
  return {
    name: 'home-community-counts',
    resolveId(id) {
      if (id === moduleId) return resolvedId
      if (id === eventsId) return `\0${eventsId}`
    },
    load(id) {
      if (id !== resolvedId && id !== `\0${eventsId}`) return
      const readData = (name) => {
        const path = new URL(`./src/data/${name}.json`, import.meta.url)
        this.addWatchFile(fileURLToPath(path))
        return JSON.parse(readFileSync(path, 'utf8'))
      }
      if (id === `\0${eventsId}`) {
        const summary = name => readData(name).map(({ date, endDate, startsAt, endsAt, calendarAllDay, lat, lng }) =>
          ({ date, endDate, startsAt, endsAt, calendarAllDay, lat, lng }))
        return `export const kiroEvents = ${JSON.stringify(summary('kiro-events'))}; export const builderEvents = ${JSON.stringify(summary('builder-events'))};`
      }
      const counts = Object.fromEntries(categories.map(category => [category, readData(category).length]))
      counts['community-builders'] = readData('community-builders-meta').total
      counts['builder-lofts'] = readData('builder-lofts').length
      const news = readData('news')
      counts.news = new Set([...news.latest.slice(0, 10), ...news.trending.slice(0, 10)]
        .map(article => article.id || article.url)).size
      return `export default ${JSON.stringify(counts)}`
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        communityDaySingapore: 'community-day-singapore/index.html',
        communityBuildersGuide: 'aws-community-builders/index.html',
        userGroupsGuide: 'aws-user-groups/index.html',
        communityEventsGuide: 'aws-community-events/index.html',
      },
    },
  },
  plugins: [
    homeCommunityCounts(),
    studentGroupSummaryPlugin(),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
