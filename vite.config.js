import { defineConfig } from 'vite'
import { studentGroupSummaryPlugin } from './scripts/student-group-summary.mjs'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Start the matching renderer while the main module downloads. Only hint
// static dependencies of that renderer, never its optional dynamic imports.
function globePreloads() {
  return {
    name: 'globe-preloads',
    apply: 'build',
    transformIndexHtml(html, { path, bundle }) {
      if (path !== '/index.html' || !bundle) return html
      const chunks = Object.values(bundle).filter(file => file.type === 'chunk')
      const filesFor = (...names) => {
        const files = new Set()
        function visit(chunk) {
          if (!chunk || files.has(chunk.fileName)) return
          files.add(chunk.fileName)
          chunk.viteMetadata?.importedCss.forEach(css => files.add(css))
          chunk.imports.forEach(id => visit(bundle[id]))
        }
        chunks.filter(chunk => names.includes(chunk.name)).forEach(visit)
        return [...files].map(file => '/' + file)
      }
      const initial = new Set(filesFor('main'))
      const extra = (...names) => filesFor(...names).filter(file => !initial.has(file))
      const routes = {
        home: extra('SplashScreen', 'homeEarth'),
        orbit: extra('ClassicGlobeScene'),
        sleek: extra('GlobeScene'),
      }
      return [{
        tag: 'script',
        injectTo: 'head',
        children: `(() => {
          const params = new URLSearchParams(location.search);
          const view = location.search ? params.get('view') : 'home';
          const routes = ${JSON.stringify(routes)};
          if (!Object.hasOwn(routes, view) || location.hash.startsWith('#recap-2026')) return;
          if (view === 'orbit' && matchMedia('(max-width: 767px), (max-height: 480px) and (max-width: 900px)').matches) return;
          function hint(href, image) {
            const link = document.createElement('link');
            link.rel = image || href.endsWith('.css') ? 'preload' : 'modulepreload';
            if (link.rel === 'preload') link.as = image ? 'image' : 'style';
            link.crossOrigin = 'anonymous';
            link.fetchPriority = 'low';
            link.href = href;
            document.head.append(link);
          }
          routes[view].forEach(file => hint(file, false));
          if (view !== 'sleek') {
            hint('/textures/earth-blue-marble.avif', true);
            hint('/textures/earth-night.avif', true);
          }
        })()`,
      }]
    },
  }
}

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
      // Bundle the shell's static graph together. Keep each renderer and
      // directory behind its existing dynamic import.
      output: {
        codeSplitting: {
          groups: [{ name: 'shell', test: /[/\\]src[/\\]main\.jsx$/ }],
        },
      },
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
    globePreloads(),
    homeCommunityCounts(),
    studentGroupSummaryPlugin(),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
