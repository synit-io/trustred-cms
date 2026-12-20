import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import { Marked, Renderer } from 'marked'
import sanitize from 'sanitize-html'

// Only these Markdown sources are public. Never sweep the working tree for documents.
const pages = [
  ['website/index.md', '', 'Startseite'],
  ['website/product.md', 'product', 'Produkt'],
  ['website/project.md', 'project', 'Projekt'],
  ['website/download.md', 'download', 'Download'],
  ['website/docs/README.md', 'docs', 'Dokumentation', 'Einstieg'],
  ['website/docs/QUICKSTART.md', 'docs/quickstart', 'Erste Website', 'Einstieg'],
  ['website/docs/EDITORIAL.md', 'docs/editorial', 'Redaktion', 'Einstieg'],
  ['website/docs/COURSES.md', 'docs/courses', 'Kurse', 'Einstieg'],
  ['website/docs/DEPLOYMENT.md', 'docs/deployment', 'Installation', 'Betrieb'],
  ['website/docs/OPERATIONS.md', 'docs/operations', 'Laufender Betrieb', 'Betrieb'],
  ['website/docs/TROUBLESHOOTING.md', 'docs/troubleshooting', 'Fehlerbehebung', 'Betrieb'],
  ['website/docs/OPERATOR_ACCEPTANCE.md', 'docs/acceptance', 'Abnahme vor Ort', 'Betrieb'],
  ['website/docs/COURSES_MIGRATION.md', 'docs/migration', 'Kursdaten übernehmen', 'Betrieb'],
  ['website/docs/DEVELOPMENT.md', 'docs/development', 'Entwicklung', 'Nachschlagen'],
  ['website/docs/ARCHITECTURE.md', 'docs/architecture', 'Architektur', 'Nachschlagen'],
  ['website/docs/API.md', 'docs/api', 'HTTP API', 'Nachschlagen'],
  ['website/docs/DESIGN_GUIDE.md', 'docs/design', 'Gestaltung', 'Nachschlagen'],
  ['website/docs/CONTRIBUTING.md', 'docs/contributing', 'Mitmachen', 'Projekt'],
  ['website/docs/CHANGELOG.md', 'docs/changelog', 'Änderungen', 'Projekt'],
  ['website/docs/LICENSE.md', 'docs/license', 'Lizenz', 'Projekt'],
].map(([source, route, title, group]) => ({ source, route, title, group }))

const site = 'https://synit-io.github.io/trustred-cms/'
const repo = 'https://github.com/synit-io/trustred-cms'
const layout = readFileSync('website/layout.html', 'utf8')
const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const downloads = new Set(['Start-TrustRed.html', 'Start-TrustRed.zip', 'SHA256SUMS'])
export function buildPages(out: string) {
  const sections = new Map<string, Set<string>>()
  const links: { source: string; target: string; anchor: string }[] = []
  mkdirSync(out, { recursive: true })
  for (const [file, name] of [
    ['src/app/favicon.ico', 'shield.ico'],
    ['public/demo-seed-images/fire-station-hero.jpg', 'station.jpg'],
    ['website/site.css', 'site.css'],
  ])
    copyFileSync(file, path.join(out, name))

  for (const { source, route, title, group } of pages) {
    const root = route ? '../'.repeat(route.split('/').length) : './'
    const toc: string[] = []
    const ids = new Set<string>()
    sections.set(source, ids)
    const renderer = new Renderer()
    renderer.heading = function ({ tokens, depth }) {
      const label = this.parser.parseInline(tokens)
      const slug = label
        .replace(/<[^>]+>/g, '')
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-')
      let id = slug
      for (let n = 1; ids.has(id); n++) id = slug + '-' + n
      ids.add(id)
      if (depth === 2) toc.push(`<a href="#${id}">${label.replace(/<[^>]+>/g, '')}</a>`)
      return `<h${depth} id="${id}">${label}</h${depth}>`
    }
    renderer.html = ({ text }) => escape(text)
    renderer.link = function ({ href, tokens }) {
      const label = this.parser.parseInline(tokens)
      let url = href
      let download = false
      if (href.startsWith(site)) {
        const file = href.slice(site.length)
        if (!downloads.has(file) && file && !pages.some((p) => p.route + '/' === file))
          throw new Error('Unknown Pages URL: ' + href)
        url = root + (downloads.has(file) ? file : file + 'index.html')
        download = file.startsWith('Start-TrustRed.')
      } else if (!/^(https?:|mailto:)/i.test(href)) {
        const [file, anchor] = href.split('#')
        const target = file ? path.join(path.dirname(source), file) : source
        const destination = pages.find((p) => p.source === target)
        if (destination) {
          if (anchor) links.push({ source, target: destination.source, anchor })
          url =
            (file ? root + path.join(destination.route, 'index.html') : '') +
            (anchor ? '#' + anchor : '')
        } else if (target === 'AGENTS.md' || /^(src|scripts|tests)\//.test(target)) {
          url = repo + (target.endsWith('/') ? '/tree/main/' : '/blob/main/') + target
        } else throw new Error(`Unlisted link in ${source}: ${href}`)
      }
      return `<a href="${escape(url)}"${download ? ' download="' + escape(path.basename(url)) + '"' : ''}>${label}</a>`
    }
    const parser = new Marked({ renderer, gfm: true })
    const html = sanitize(parser.parse(readFileSync(source, 'utf8'), { async: false }), {
      allowedTags: [...sanitize.defaults.allowedTags, 'input'],
      allowedAttributes: {
        a: ['href', 'download'],
        input: ['type', 'checked', 'disabled'],
        '*': ['id'],
      },
      allowedSchemes: ['https', 'http', 'mailto'],
      allowProtocolRelative: false,
    })
    const navLink = (slug: string, text: string, active = slug === route) =>
      `<a href="${root}${slug}/index.html"${active ? ' aria-current="page"' : ''}>${text}</a>`
    const nav =
      navLink('product', 'Produkt') +
      navLink('docs', 'Dokumentation', Boolean(group)) +
      navLink('project', 'Projekt')
    let content: string
    if (!route) {
      const [hero, paths, about] = html.split(/<hr\s*\/?>/)
      if (!hero || !paths || !about) throw new Error('Expected three homepage sections')
      content = `<section class="hero"><div class="wrap split">
        <div><div class="eyebrow">Selbst gehostet · Von <a href="https://www.synit.io/products/trustred">synit.io</a></div>${hero}</div>
        <img src="station.jpg" width="1600" height="900" alt="Feuerwehrfahrzeug vor dem Gerätehaus">
      </div></section>
      <section class="wrap paths">${paths}</section>
      <section class="about"><div class="wrap">${about}</div></section>`
    } else {
      const sidebar = group
        ? [...new Set(pages.map((p) => p.group).filter(Boolean))]
            .map(
              (category) =>
                `<h2>${category}</h2>` +
                pages
                  .filter((p) => p.group === category)
                  .map((p) => navLink(p.route, p.title))
                  .join(''),
            )
            .join('')
        : ''
      const side = sidebar
        ? `<nav class="guides" aria-label="Anleitungen">${sidebar}</nav>
        <details class="mobile"><summary>Anleitungen anzeigen</summary>${sidebar}</details>`
        : ''
      const outline = toc.length
        ? `<nav class="toc" aria-label="Auf dieser Seite"><h2>Auf dieser Seite</h2>${toc.join('')}</nav>`
        : ''
      const body =
        group && toc.length > 1
          ? html.replace(
              '</h1>',
              () =>
                `</h1><details class="mobile sections"><summary>Auf dieser Seite</summary>${toc.join('')}</details>`,
            )
          : html
      content = `<div class="wrap reading ${group ? 'docs' : ''}">${side}
        <article class="${group ? 'guide' : route}"><div class="eyebrow">${group || 'TrustRed CMS'}</div>${body}</article>${outline}</div>`
    }
    const values: Record<string, string> = { root, nav, content, title }
    mkdirSync(path.join(out, route), { recursive: true })
    writeFileSync(
      path.join(out, route, 'index.html'),
      layout.replace(/{{(\w+)}}/g, (_, key) => values[key]),
    )
  }
  for (const { source, target, anchor } of links) {
    if (!sections.get(target)?.has(anchor))
      throw new Error(`Missing section in ${source}: ${target}#${anchor}`)
  }
  console.log(`Built ${pages.length} pages in ${out}`)
}

if (import.meta.main) buildPages('out/pages')
