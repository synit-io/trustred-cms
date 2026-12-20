import 'dotenv/config'

import { access, copyFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createLocalReq, getPayload, type Payload } from 'payload'
import { isDisposableDemo } from '../src/lib/trustred/courses/demo'
import { maintainDemo } from '../src/lib/trustred/courses/demo-reset'

import type { Media, PageCoursesBlock } from '../src/payload-types'
import config from '../src/payload.config'
import {
  defaultHomePage,
  defaultManagedPages,
  defaultSiteSettings,
  fallbackFeedData,
} from '../src/lib/trustred/defaults'
import {
  assertDemoContentAllowed,
  DEMO_SEED_ID,
} from '../src/lib/trustred/demo-content-guard'
import { getBuiltInWarningPresets } from '../src/lib/trustred/warning-presets'
import { ensureDefaultPublicForms } from '../src/lib/trustred/public-forms'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const demoImageDir = path.resolve(dirname, '..', 'public', 'demo-seed-images')
const localMediaDir = path.resolve(dirname, '..', 'media')

const starterLookupField = {
  crew: 'name',
  equipment: 'slug',
  events: 'title',
  faqs: 'question',
  operations: 'operationNumber',
  posts: 'title',
} as const

const demoMediaDefinitions = {
  equipment: {
    alt: 'Geöffnetes Gerätefach des TSF-W der Freiwilligen Feuerwehr Musterstadt',
    category: 'equipment',
    fileName: 'equipment-compartment.jpg',
  },
  hero: {
    alt: 'Feuerwehrfahrzeug vor dem Feuerwehrhaus Musterstadt',
    category: 'general',
    fileName: 'fire-station-hero.jpg',
  },
  openDay: {
    alt: 'Tag der offenen Tür am Feuerwehrhaus Musterstadt',
    category: 'events',
    fileName: 'open-day.jpg',
  },
  storm: {
    alt: 'Unwettereinsatz der Freiwilligen Feuerwehr Musterstadt',
    category: 'operations',
    fileName: 'storm-operation.jpg',
  },
  training: {
    alt: 'Übungsabend der Freiwilligen Feuerwehr Musterstadt',
    category: 'events',
    fileName: 'training-evening.jpg',
  },
} as const

type DemoMediaKey = keyof typeof demoMediaDefinitions
type DemoMediaMap = Record<DemoMediaKey, number | string>
type BasePage = {
  layout: readonly Record<string, unknown>[]
  navigationLabel?: string
  navigationOrder?: number
  showInNavigation?: boolean
  slug: string
  summary?: string
  title: string
}
type StarterRecord = Record<string, unknown>

const cleanSiteSettings = {
  ...defaultSiteSettings,
  announcement: {
    enabled: false,
    label: '',
    message: '',
  },
  contact: {
    address: '',
    email: '',
    emergencyNumber: '112',
  },
  departmentName: 'Ihre Organisation',
  legal: {
    imprintText: '',
    organizationName: '',
    responsiblePerson: '',
  },
  siteName: 'Ihre Organisation',
  taglinePrimary: 'Schnell startklar.',
  taglineSecondary: 'Inhalte, Navigation und Formulare direkt anpassen.',
}

const cleanHomePage = {
  layout: [
    {
      blockType: 'hero',
      copy: 'Startseite fuer aktuelle Hinweise, Termine, Kontaktwege und redaktionell gepflegte Inhalte.',
      eyebrow: 'Willkommen',
      headline: 'Startseite einrichten',
      primaryActionHref: '/kontakt',
      primaryActionLabel: 'Kontakt',
      secondaryActionHref: '/mitmachen',
      secondaryActionLabel: 'Mitmachen',
    },
    {
      blockType: 'stats',
      items: [
        { label: 'Aktive Inhalte', value: '0' },
        { label: 'Termine', value: '0' },
        { label: 'Einsaetze', value: '0' },
        { label: 'Profile', value: '0' },
      ],
    },
    {
      blockType: 'feed',
      eyebrow: 'Aktuelles',
      headline: 'Neuigkeiten',
      intro: 'Dieser Bereich zeigt veroeffentlichte Beitraege, sobald Inhalte angelegt sind.',
      limit: 3,
      source: 'posts',
    },
    {
      blockType: 'feed',
      eyebrow: 'Termine',
      headline: 'Kommende Termine',
      intro: 'Dieser Bereich zeigt oeffentliche Termine, sobald sie angelegt sind.',
      limit: 4,
      source: 'events',
    },
    {
      blockType: 'warnings',
      eyebrow: 'Warnungen',
      headline: 'Wetter und Warnungen',
      intro: 'Warnmodule koennen ueber Presets an die gewuenschte Region angebunden werden.',
      ninaPresetKey: '',
      presetKey: 'dwd-rheinland-pfalz',
      provider: 'dwd' as const,
      showWeatherMap: false,
      showWildfireMap: false,
    },
    {
      blockType: 'banner',
      label: 'Kontakt',
      primaryHref: '/kontakt',
      primaryLabel: 'Kontakt aufnehmen',
      secondaryHref: '/manage',
      secondaryLabel: 'Inhalte verwalten',
      text: 'Passe Inhalte, Navigation und Formulare im Redaktionsbereich an.',
      title: 'Bereit fuer eigene Inhalte',
    },
  ],
  navigationLabel: 'Start',
  navigationOrder: 1,
  showInNavigation: true,
  slug: 'home',
  summary: 'Startseite mit Basisstruktur.',
  title: 'Start',
} satisfies BasePage

const cleanManagedPages = [
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Uebersicht fuer redaktionelle Beitraege und aktuelle Hinweise.',
        eyebrow: 'Aktuelles',
        headline: 'Aktuelles',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/',
        secondaryActionLabel: 'Startseite',
      },
      {
        blockType: 'feed',
        eyebrow: 'Beitraege',
        headline: 'Neueste Meldungen',
        intro: 'Sobald Beitraege veroeffentlicht sind, erscheinen sie hier automatisch.',
        limit: 6,
        source: 'posts',
      },
    ],
    navigationLabel: 'Aktuelles',
    navigationOrder: 2,
    showInNavigation: true,
    slug: 'aktuelles',
    summary: 'Aktuelles und redaktionelle Hinweise.',
    title: 'Aktuelles',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Uebersicht fuer kommende oeffentliche Termine.',
        eyebrow: 'Termine',
        headline: 'Termine',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/',
        secondaryActionLabel: 'Startseite',
      },
      {
        blockType: 'feed',
        eyebrow: 'Kalender',
        headline: 'Kommende Termine',
        intro: 'Sobald Termine angelegt sind, erscheinen sie hier automatisch.',
        limit: 6,
        source: 'events',
      },
    ],
    navigationLabel: 'Termine',
    navigationOrder: 3,
    showInNavigation: true,
    slug: 'termine',
    summary: 'Kommende oeffentliche Termine.',
    title: 'Termine',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Archivseite fuer vergangene Termine.',
        eyebrow: 'Archiv',
        headline: 'Terminarchiv',
        primaryActionHref: '/termine',
        primaryActionLabel: 'Aktuelle Termine',
        secondaryActionHref: '/',
        secondaryActionLabel: 'Startseite',
      },
      {
        blockType: 'feed',
        eyebrow: 'Archiv',
        headline: 'Termine im Rueckblick',
        intro: 'Vergangene Termine koennen hier redaktionell ergaenzt werden.',
        limit: 6,
        source: 'events',
      },
    ],
    navigationLabel: 'Terminarchiv',
    navigationOrder: 30,
    showInNavigation: false,
    slug: 'termine-archiv',
    summary: 'Archivierte Termine.',
    title: 'Terminarchiv',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Oeffentliche, datenschutzkonforme Uebersicht freigegebener Einsaetze.',
        eyebrow: 'Einsaetze',
        headline: 'Einsatzhistorie',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/',
        secondaryActionLabel: 'Startseite',
      },
      {
        blockType: 'operations-log',
        eyebrow: 'Einsatzlog',
        headline: 'Freigegebene Einsaetze',
        intro: 'Sobald Einsaetze freigegeben sind, erscheinen sie hier automatisch.',
        maxItems: 100,
        showFilters: true,
        showStats: true,
      },
    ],
    navigationLabel: 'Einsatzhistorie',
    navigationOrder: 4,
    showInNavigation: true,
    slug: 'einsaetze',
    summary: 'Oeffentliche Einsatzhistorie.',
    title: 'Einsatzhistorie',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Uebersicht fuer Fahrzeuge, Ausstattung und Technikprofile.',
        eyebrow: 'Technik',
        headline: 'Technik',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/',
        secondaryActionLabel: 'Startseite',
      },
      {
        blockType: 'tech-overview',
        eyebrow: 'Technikuebersicht',
        headline: 'Fahrzeuge und Technikprofile',
        intro: 'Sobald Technikprofile angelegt sind, erscheinen sie hier automatisch.',
        maxItems: 12,
        showFeaturedProfile: true,
        showStats: true,
      },
      {
        blockType: 'tech-details',
        eyebrow: 'Detailbereich',
        headline: 'Technikdetail',
        intro: 'Optionaler Detailblock fuer ein ausgewaehltes Technikprofil.',
        showCompartments: true,
        showHighlights: true,
      },
    ],
    navigationLabel: 'Technik',
    navigationOrder: 5,
    showInNavigation: true,
    slug: 'technik',
    summary: 'Technikprofile und Ausstattung.',
    title: 'Technik',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Hinweise fuer Alltag, Veranstaltungen und Notfaelle.',
        eyebrow: 'Sicherheit',
        headline: 'Sicherheit',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/faq',
        secondaryActionLabel: 'FAQ',
      },
      {
        blockType: 'warnings',
        eyebrow: 'Warnungen',
        headline: 'Warnungen und Lage',
        intro: 'Warnmodule lassen sich ueber Presets an die gewuenschte Region anbinden.',
        ninaPresetKey: '',
        presetKey: 'dwd-rheinland-pfalz',
        provider: 'dwd' as const,
        showWeatherMap: false,
        showWildfireMap: false,
      },
      {
        blockType: 'feed',
        eyebrow: 'FAQ',
        headline: 'Passende Antworten',
        intro: 'FAQ-Inhalte erscheinen hier automatisch, sobald sie angelegt sind.',
        limit: 4,
        source: 'faqs',
      },
    ],
    navigationLabel: 'Sicherheit',
    navigationOrder: 6,
    showInNavigation: true,
    slug: 'sicherheit',
    summary: 'Sicherheits- und Vorsorgehinweise.',
    title: 'Sicherheit',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Kontaktseite mit Formularanbindung.',
        eyebrow: 'Kontakt',
        headline: 'Kontakt',
        primaryActionHref: '/faq',
        primaryActionLabel: 'FAQ',
        secondaryActionHref: '/mitmachen',
        secondaryActionLabel: 'Mitmachen',
      },
      {
        blockType: 'form',
        eyebrow: 'Kontaktformular',
        formMode: 'preset',
        headline: 'Allgemeine Anfrage',
        intro: 'Nutze dieses Formular fuer allgemeine Rueckfragen.',
        presetKey: 'contact',
      },
    ],
    navigationLabel: 'Kontakt',
    navigationOrder: 7,
    showInNavigation: true,
    slug: 'kontakt',
    summary: 'Kontaktseite mit Formular.',
    title: 'Kontakt',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Einstiegsseite fuer Interessierte und Unterstuetzende.',
        eyebrow: 'Mitmachen',
        headline: 'Mitmachen',
        primaryActionHref: '/termine',
        primaryActionLabel: 'Termine ansehen',
        secondaryActionHref: '/kontakt',
        secondaryActionLabel: 'Kontakt',
      },
      {
        blockType: 'form',
        eyebrow: 'Mitmachen Formular',
        formMode: 'preset',
        headline: 'Interesse senden',
        intro: 'Direkter Einstieg fuer unverbindliche Anfragen.',
        presetKey: 'join',
      },
    ],
    navigationLabel: 'Mitmachen',
    navigationOrder: 8,
    showInNavigation: true,
    slug: 'mitmachen',
    summary: 'Mitmachen- und Kontaktseite.',
    title: 'Mitmachen',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Antworten auf haeufige Fragen.',
        eyebrow: 'FAQ',
        headline: 'FAQ',
        primaryActionHref: '/kontakt',
        primaryActionLabel: 'Kontakt',
        secondaryActionHref: '/mitmachen',
        secondaryActionLabel: 'Mitmachen',
      },
      {
        blockType: 'feed',
        eyebrow: 'Fragen',
        headline: 'Antworten',
        intro: 'FAQ-Inhalte erscheinen hier automatisch, sobald sie angelegt sind.',
        limit: 8,
        source: 'faqs',
      },
    ],
    navigationLabel: 'FAQ',
    navigationOrder: 20,
    showInNavigation: true,
    slug: 'faq',
    summary: 'Haeufige Fragen und Antworten.',
    title: 'FAQ',
  },
  {
    layout: [
      {
        blockType: 'hero',
        copy: 'Uebersicht fuer Team- und Rollenprofile.',
        eyebrow: 'Team',
        headline: 'Team',
        primaryActionHref: '/mitmachen',
        primaryActionLabel: 'Mitmachen',
        secondaryActionHref: '/kontakt',
        secondaryActionLabel: 'Kontakt',
      },
      {
        blockType: 'feed',
        eyebrow: 'Profile',
        headline: 'Teamprofile',
        intro: 'Teamprofile erscheinen hier automatisch, sobald sie angelegt sind.',
        limit: 6,
        source: 'crew',
      },
    ],
    navigationLabel: 'Team',
    navigationOrder: 21,
    showInNavigation: true,
    slug: 'team',
    summary: 'Team- und Rollenprofile.',
    title: 'Team',
  },
] satisfies BasePage[]

function hasS3Storage() {
  return Boolean(
    process.env.S3_BUCKET?.trim() &&
    process.env.S3_REGION?.trim() &&
    process.env.S3_ACCESS_KEY_ID?.trim() &&
    process.env.S3_SECRET_ACCESS_KEY?.trim(),
  )
}

async function fileExists(filePath: string) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

type LocalMediaFiles = {
  filename?: string | null
  sizes?: Record<string, { filename?: string | null } | null | undefined> | null
}

function getLocalMediaFilenames(media: LocalMediaFiles) {
  const filenames = [media.filename]

  if (media.sizes) {
    for (const size of Object.values(media.sizes)) {
      filenames.push(size?.filename)
    }
  }

  return filenames.filter((filename): filename is string => Boolean(filename))
}

async function localMediaFilesExist(media: LocalMediaFiles) {
  if (hasS3Storage()) {
    return true
  }

  const filenames = getLocalMediaFilenames(media)
  if (filenames.length === 0) {
    return false
  }

  const checks = await Promise.all(
    filenames.map((filename) => fileExists(path.join(localMediaDir, filename))),
  )

  return checks.every(Boolean)
}

async function ensureLocalDemoMediaFiles(media: LocalMediaFiles, sourcePath: string) {
  if (hasS3Storage()) {
    return
  }

  const filenames = getLocalMediaFilenames(media)
  if (filenames.length === 0) {
    return
  }

  await mkdir(localMediaDir, { recursive: true })

  for (const filename of filenames) {
    const targetPath = path.join(localMediaDir, filename)
    if (await fileExists(targetPath)) {
      continue
    }

    await copyFile(sourcePath, targetPath)
  }
}

async function ensureGlobal(
  payload: Awaited<ReturnType<typeof getPayload>>,
  settings = defaultSiteSettings,
) {
  // The Local API applies default field values even when no settings are saved.
  const current = await payload.db.findGlobal({
    slug: 'site-settings',
  })

  if (current?.id != null) {
    return
  }

  await payload.updateGlobal({
    slug: 'site-settings',
    data: settings,
  })
}

async function ensureDemoMedia(
  payload: Awaited<ReturnType<typeof getPayload>>,
): Promise<DemoMediaMap> {
  const result = {} as DemoMediaMap

  for (const [key, definition] of Object.entries(demoMediaDefinitions) as Array<
    [DemoMediaKey, (typeof demoMediaDefinitions)[DemoMediaKey]]
  >) {
    const existing = await payload.find({
      collection: 'media',
      limit: 1,
      where: {
        alt: {
          equals: definition.alt,
        },
      },
    })

    const filePath = path.join(demoImageDir, definition.fileName)
    const data = await readFile(filePath)

    if (existing.docs[0]?.id) {
      const existingMedia = existing.docs[0]
      result[key] = existingMedia.id

      if (await localMediaFilesExist(existingMedia)) {
        continue
      }

      if (existingMedia.filename) {
        await ensureLocalDemoMediaFiles(existingMedia, filePath)
        continue
      }

      const updatedMedia = (await payload.update({
        collection: 'media',
        id: existingMedia.id,
        data: {
          alt: definition.alt,
          category: definition.category,
          demoSeedId: DEMO_SEED_ID,
        },
        file: {
          data,
          mimetype: 'image/jpeg',
          name: definition.fileName,
          size: data.byteLength,
        },
      } as never)) as unknown as Media

      await ensureLocalDemoMediaFiles(updatedMedia, filePath)

      continue
    }

    const media = (await payload.create({
      collection: 'media',
      data: {
        alt: definition.alt,
        category: definition.category,
        demoSeedId: DEMO_SEED_ID,
      },
      file: {
        data,
        mimetype: 'image/jpeg',
        name: definition.fileName,
        size: data.byteLength,
      },
    } as never)) as unknown as Media

    result[key] = media.id
    await ensureLocalDemoMediaFiles(media, filePath)
  }

  return result
}

async function ensureWarningPresets(payload: Awaited<ReturnType<typeof getPayload>>) {
  for (const preset of getBuiltInWarningPresets()) {
    const existing = await payload.find({
      collection: 'warning-presets',
      limit: 1,
      where: {
        key: {
          equals: preset.key,
        },
      },
    })

    if (existing.docs.length > 0) {
      continue
    }

    await payload.create({
      collection: 'warning-presets',
      data: {
        ...preset,
        isSystemPreset: true,
      },
    })
  }
}

function withHomeHeroImage(page: typeof defaultHomePage, mediaIds: DemoMediaMap) {
  return {
    ...page,
    layout: page.layout.map((block, index) => {
      if (index === 0 && block.blockType === 'hero') {
        return {
          ...block,
          heroImage: mediaIds.hero,
        }
      }

      return block
    }),
  }
}

async function ensureHomePage(
  payload: Awaited<ReturnType<typeof getPayload>>,
  mediaIds: DemoMediaMap,
) {
  const existing = await payload.find({
    collection: 'pages',
    limit: 1,
    where: {
      slug: {
        equals: 'home',
      },
    },
  })

  if (existing.docs.length > 0) {
    return
  }

  const home = withHomeHeroImage(defaultHomePage, mediaIds)
  const courses: PageCoursesBlock = {
    blockType: 'courses',
    headline: 'Unsere Kurse',
    selection: 'upcoming',
    limit: 3,
    showAvailability: true,
    showCatalogueLink: true,
  }
  await payload.create({
    collection: 'pages',
    data: {
      ...home,
      layout: isDisposableDemo() ? [...home.layout, courses] : home.layout,
      _status: 'published',
    },
  } as never)
}

function withStarterPageRelationships(
  page: (typeof defaultManagedPages)[number],
  featuredEquipmentId?: number | string | null,
) {
  if (!featuredEquipmentId) {
    return page
  }

  return {
    ...page,
    layout: page.layout.map((block) => {
      if (block.blockType === 'tech-overview') {
        return {
          ...block,
          featuredEquipment: featuredEquipmentId,
        }
      }

      if (block.blockType === 'tech-details') {
        return {
          ...block,
          equipment: featuredEquipmentId,
        }
      }

      return block
    }),
  }
}

async function ensureManagedPages(payload: Awaited<ReturnType<typeof getPayload>>) {
  const starterEquipment = await payload.find({
    collection: 'equipment',
    limit: 1,
    sort: 'name',
  })
  const featuredEquipmentId = starterEquipment.docs[0]?.id ?? null

  for (const page of defaultManagedPages) {
    const pageData = withStarterPageRelationships(page, featuredEquipmentId)
    const existing = await payload.find({
      collection: 'pages',
      limit: 1,
      where: {
        slug: {
          equals: pageData.slug,
        },
      },
    })

    if (existing.docs.length > 0) {
      continue
    }

    await payload.create({
      collection: 'pages',
      data: {
        ...pageData,
        _status: 'published',
      },
    } as never)
  }
}

async function ensurePage(payload: Awaited<ReturnType<typeof getPayload>>, page: BasePage) {
  const existing = await payload.find({
    collection: 'pages',
    limit: 1,
    where: {
      slug: {
        equals: page.slug,
      },
    },
  })

  if (existing.docs.length > 0) {
    return
  }

  await payload.create({
    collection: 'pages',
    data: {
      ...page,
      _status: 'published',
    },
  } as never)
}

async function ensureCleanBasePages(payload: Awaited<ReturnType<typeof getPayload>>) {
  await ensurePage(payload, cleanHomePage)

  for (const page of cleanManagedPages) {
    await ensurePage(payload, page)
  }
}

function getStarterSeedData(collection: keyof typeof fallbackFeedData, item: StarterRecord) {
  if (collection === 'posts') {
    return {
      ...item,
      _status: 'published',
      content: item.content ?? item.excerpt ?? item.title,
      demoSeedId: DEMO_SEED_ID,
    }
  }

  return { ...item, demoSeedId: DEMO_SEED_ID }
}

function withDemoMedia(
  collection: keyof typeof fallbackFeedData,
  item: StarterRecord,
  mediaIds: DemoMediaMap,
) {
  const lookupValue = String(item[starterLookupField[collection]] ?? '')

  if (collection === 'posts') {
    const postImages: Record<string, number | string> = {
      'Erfolgreicher Übungsabend zur Technischen Hilfeleistung': mediaIds.training,
      'Jugendfeuerwehr zeigt Teamarbeit beim Aktionstag': mediaIds.openDay,
      'Neue Gerätefächer machen das TSF-W noch schneller einsatzbereit': mediaIds.equipment,
      'Unwetterlage sicher abgearbeitet': mediaIds.storm,
    }

    return {
      ...item,
      featuredImage: postImages[lookupValue] ?? mediaIds.hero,
    }
  }

  if (collection === 'events') {
    const eventImages: Record<string, number | string> = {
      'Aktionstag für Kinder und Jugendliche': mediaIds.openDay,
      'Erste Hilfe für Bürger': mediaIds.openDay,
      'Offener Übungsabend mit Technikvorführung': mediaIds.training,
      'Jahresabschlussübung am Gerätehaus': mediaIds.training,
    }

    return {
      ...item,
      featuredImage: eventImages[lookupValue] ?? mediaIds.training,
    }
  }

  if (collection === 'operations') {
    return {
      ...item,
      featuredImage: lookupValue === 'E-2026-013' ? mediaIds.hero : mediaIds.storm,
    }
  }

  if (collection === 'equipment') {
    const equipmentImages: Record<string, number | string> = {
      'lf-10': mediaIds.hero,
      mtw: mediaIds.openDay,
      'tsf-w': mediaIds.equipment,
    }

    return {
      ...item,
      compartments: Array.isArray(item.compartments)
        ? item.compartments.map((compartment) => ({
            ...(compartment as StarterRecord),
            image: mediaIds.equipment,
            showImagePlaceholder: false,
          }))
        : item.compartments,
      heroImage: equipmentImages[lookupValue] ?? mediaIds.equipment,
    }
  }

  if (collection === 'crew') {
    return {
      ...item,
      portrait: mediaIds.openDay,
    }
  }

  return item
}

async function seedCollectionIfEmpty(
  payload: Awaited<ReturnType<typeof getPayload>>,
  collection: keyof typeof fallbackFeedData,
  mediaIds: DemoMediaMap,
) {
  const existing = await payload.find({
    collection,
    limit: 200,
  })

  const lookupField = starterLookupField[collection]

  if (existing.docs.length === 0) {
    for (const item of fallbackFeedData[collection]) {
      const record = item as unknown as StarterRecord
      await payload.create({
        collection,
        data: getStarterSeedData(collection, withDemoMedia(collection, record, mediaIds)),
      } as never)
    }

    return
  }

  for (const item of fallbackFeedData[collection]) {
    const record = item as unknown as StarterRecord
    const lookupValue = String(record[lookupField] ?? '')
    const match = existing.docs.find(
      (doc) => String((doc as unknown as StarterRecord)[lookupField] ?? '') === lookupValue,
    )

    if (!match) {
      await payload.create({
        collection,
        data: getStarterSeedData(collection, withDemoMedia(collection, record, mediaIds)),
      } as never)

      continue
    }

    // Records that already exist keep their editorial state; the seeder only fills
    // gaps.
    void match
  }
}

async function prepareDemoWorkspace(payload: Payload) {
  const password = process.env.TRUSTRED_DEMO_LOGIN
  if (!password) throw new Error('Start the disposable demo through its supervisor.')
  const req = await createLocalReq({ context: { trustedUserProvisioning: true } }, payload)
  await payload.create({
    collection: 'users',
    data: {
      displayName: 'Demo Redaktion',
      email: 'demo@example.test',
      password,
      roles: ['editor', 'operations', 'course-admin'],
    },
    req,
  })
  const { docs: [course] } = await payload.find({
    collection: 'courses',
    where: { slug: { equals: 'demo-erste-hilfe' } },
    limit: 1,
    depth: 0,
    req,
  })
  if (!course) throw new Error('Missing demonstration course.')
  await payload.create({
    collection: 'events',
    req,
    data: {
      title: 'Erste Hilfe zum Mitmachen',
      slug: 'erste-hilfe-zum-mitmachen',
      summary: 'Übungstermin mit direkter Kursanmeldung.',
      eventType: 'oeffentlich',
      visibility: 'public',
      startsAt: course.startsAt,
      endsAt: course.endsAt,
      location: course.location,
      registrationEnabled: true,
      courseId: course.id,
      demoSeedId: DEMO_SEED_ID,
    },
  })
}

export async function seedContent({ emptyMode = false }: { emptyMode?: boolean } = {}) {
  if (!emptyMode) {
    assertDemoContentAllowed('the starter demo content')
  }

  const payload = await getPayload({ config })

  if (isDisposableDemo()) {
    if (emptyMode || !(await maintainDemo('seed'))) throw new Error('Expected a new demo site.')
  }

  await ensureGlobal(payload, emptyMode ? cleanSiteSettings : defaultSiteSettings)
  await ensureWarningPresets(payload)
  await ensureDefaultPublicForms(payload)

  if (emptyMode) {
    await ensureCleanBasePages(payload)
    console.log('Seed completed in empty mode.')
    return
  }

  const mediaIds = await ensureDemoMedia(payload)

  await seedCollectionIfEmpty(payload, 'posts', mediaIds)
  await seedCollectionIfEmpty(payload, 'events', mediaIds)
  await seedCollectionIfEmpty(payload, 'operations', mediaIds)
  await seedCollectionIfEmpty(payload, 'crew', mediaIds)
  await seedCollectionIfEmpty(payload, 'equipment', mediaIds)
  await seedCollectionIfEmpty(payload, 'faqs', mediaIds)
  if (isDisposableDemo()) await prepareDemoWorkspace(payload)
  await ensureHomePage(payload, mediaIds)
  await ensureManagedPages(payload)

  console.log('Seed completed with starter content.')
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))

if (isDirectExecution) {
  void seedContent({ emptyMode: new Set(process.argv.slice(2)).has('--empty') })
    .finally(async () => {
      const payload = await getPayload({ config })
      await payload.destroy()
    })
    // Avoid the observed implicit-shutdown crash on Alpine ARM64 after Payload closes.
    .then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error)
        process.exit(1)
      },
    )
}
