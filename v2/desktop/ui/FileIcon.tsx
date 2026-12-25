import { computed } from 'nsh'
import { Icon, type Glyph, type Ink } from './controls'
import { fileTypes } from './fileTypes.generated'

function lookup(table: Record<string, Glyph>, key: string) {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

function fileGlyph(name: string): Glyph {
  const special = lookup(fileTypes.filenames, name)
  if (special) {
    return special
  }
  if (/^\.env(?:\.|$)/.test(name)) {
    return 'FileLock'
  }
  if (/^dockerfile(?:\.|$)/.test(name)) {
    return 'FileCog'
  }
  if (/^makefile(?:\.|$)/.test(name)) {
    return 'FileTerminal'
  }
  const dot = name.lastIndexOf('.')
  if (dot <= 0) {
    return 'File'
  }
  const suffix = fileTypes.compound.find((ext) => name.endsWith(`.${ext}`)) ?? name.slice(dot + 1)
  return lookup(fileTypes.extensions, suffix) ?? 'File'
}

const glyphInks: Partial<Record<Glyph, Ink>> = {
  FileText: 'file-script',
  FileCode: 'file-script',
  FileKey: 'file-data',
  FileLock: 'file-data',
  FileArchive: 'file-data',
  FileBraces: 'file-data',
  FileSpreadsheet: 'file-shell',
  FileTerminal: 'file-shell',
  FilePlay: 'file-media',
  FileMusic: 'file-media',
  FileImage: 'file-media'
}

function fileInk(name: string, glyph: Glyph): Ink {
  if (/\.(?:[cm]?jsx?|jsonc?|ya?ml)$/.test(name)) {
    return 'file-data'
  }
  if (/\.(?:html?|s?css|xml|rs|swift|vue)$/.test(name)) {
    return 'file-markup'
  }
  return glyphInks[glyph] ?? 'muted-foreground'
}

export function FileIcon(props: { path: string; size?: number; muted?: boolean }) {
  const name = computed(() => props.path.split(/[/\\]/).at(-1)?.toLowerCase() ?? '')
  const glyph = computed(() => fileGlyph(name()))
  return (
    <Icon
      name={glyph()}
      size={props.size ?? 15}
      ink={props.muted ? 'git-decoration-ignored' : fileInk(name(), glyph())}
    />
  )
}
