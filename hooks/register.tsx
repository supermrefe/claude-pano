import { atom, read, update } from 'claude-code'
import type { Register, EngineInterface } from 'claude-code'

import type { Pano, PanoSatir, PanoCikti } from '../types'

const PANE = 'pano'
const ARALIK = 30_000

const veri = atom({ plugin: 'pano', key: 'veri' } as const, { uretildi: 0, satirlar: [] } as Pano, { shape: 'pano-1' })
const acikCikti = atom({ plugin: 'pano', key: 'acikCikti' } as const, [] as string[], { shape: 'acikcikti-1' })
const sessizAcik = atom({ plugin: 'pano', key: 'sessizAcik' } as const, false, { shape: 'sessiz-1' })

type Durum = PanoSatir['durum']
const SIRA: Durum[] = ['bende', 'yarim', 'calisiyor', 'baskasinda', 'yeni', 'sessiz', 'arsiv']

const YAZI = {
  tr: {
    bende: 'Bende bekleyen', yarim: 'Yarım kalan', calisiyor: 'Çalışıyor',
    baskasinda: 'Başkasında bekleyen', yeni: 'Yeni biten', sessiz: 'Sessiz / tamamlandı', arsiv: 'Arşivlenen (son 7 gün)',
    yenile: 'Yenile', gizle: 'Sessiz ve arşivi gizle', goster: 'Sessiz ve arşivi göster',
    sende: 'Sende:', not: 'Not:', hata: 'Okunamadı:', acilmadi: 'Oturum açılamadı',
    ozet: (b: number, c: number) => `${b} bende · ${c} çalışıyor`, acildi: 'Pano açıldı.',
    arka: (n: number) => `arka planda ${n} iş sürüyor`,
    ciktilar: 'Çıktılar', arsivCikti: 'Daha eski arşivlenmiş oturumların çıktıları', klasorde: 'klasörde', dosyaAcilmadi: 'Dosya açılamadı',
  },
  en: {
    bende: 'Waiting on me', yarim: 'Interrupted', calisiyor: 'Working',
    baskasinda: 'Waiting on others', yeni: 'Just finished', sessiz: 'Quiet / done', arsiv: 'Archived (last 7 days)',
    yenile: 'Refresh', gizle: 'Hide quiet and archived', goster: 'Show quiet and archived',
    sende: 'Your move:', not: 'Note:', hata: 'Could not read:', acilmadi: 'Could not open the session',
    ozet: (b: number, c: number) => `${b} waiting on me · ${c} working`, acildi: 'Pano opened.',
    arka: (n: number) => `${n} background job${n > 1 ? 's' : ''} running`,
    ciktilar: 'Outputs', arsivCikti: 'Outputs of older archived sessions', klasorde: 'folder', dosyaAcilmadi: 'Could not open the file',
  },
}

const RENK: Record<Durum, string> = {
  bende: '#ff6a00',
  yarim: '#e5484d',
  calisiyor: '#2f81f7',
  baskasinda: '#a371f7',
  yeni: '#3fd0c9',
  sessiz: '#3fb68b',
  arsiv: '#9aa1ad',
}

const betik = ($: EngineInterface) => `${$.plugin.root}/scripts/pano.mjs`

function saat(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function yenile($: EngineInterface): Promise<void> {
  try {
    const r = await $.process.run(['node', betik($), '--json'], { timeoutMs: 20_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr.slice(0, 200) || 'script failed')
    const p = JSON.parse(r.stdout) as Pano
    await update($, veri, () => p)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await update($, veri, old => ({ ...old, hata: msg }))
  }
}

// The desktop pane makes only https links clickable, so the script asks the OS to open claude:// links.
async function oturumuAc($: EngineInterface, link: string, y: (typeof YAZI)['tr']): Promise<void> {
  if (!/^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f-]+$/.test(link)) return
  try {
    const r = await $.process.run(['node', betik($), '--open', link], { timeoutMs: 10_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr)
  } catch {
    $.ui.toast(y.acilmadi)
  }
}

async function dosyaAc($: EngineInterface, c: PanoCikti, klasorde: boolean, y: (typeof YAZI)['tr']): Promise<void> {
  try {
    const arg = c.tur === 'artifact' ? ['--open', c.yol] : [klasorde ? '--reveal' : '--open-file', c.yol]
    const r = await $.process.run(['node', betik($), ...arg], { timeoutMs: 10_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr)
  } catch {
    $.ui.toast(y.dosyaAcilmadi)
  }
}

async function ac($: EngineInterface) {
  return $.ui.open({ id: PANE, title: 'Pano' })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'pano', description: 'Open the live board of all your sessions' })
    await yenile($)
    $.clock.every(ARALIK, () => {
      void yenile($)
    })
    void ac($)
    return started
  })

  on('command.run', { command: 'pano' }, async $ => {
    await yenile($)
    await ac($)
    const p = await read($, veri)
    return { text: YAZI[p.dil === 'tr' ? 'tr' : 'en'].acildi }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const p = await read($, veri)
    const acik = await read($, sessizAcik)
    const acikC = await read($, acikCikti)
    const y = YAZI[p.dil === 'tr' ? 'tr' : 'en']
    const say = (d: Durum) => p.satirlar.filter(s => s.durum === d).length
    const cMap = new Map<string, PanoCikti[]>()
    for (const c of p.ciktilar ?? []) {
      const v = cMap.get(c.oturumLink) ?? []
      v.push(c)
      cMap.set(c.oturumLink, v)
    }
    for (const v of cMap.values()) v.sort((x, z) => Number(x.tur === 'kod') - Number(z.tur === 'kod') || z.zaman - x.zaman)
    const varOlan = new Set(p.satirlar.map(s => s.link))
    const arsiv = [...cMap].filter(([l]) => !varOlan.has(l))

    const ciktiListesi = (link: string, cs: PanoCikti[]) => {
      const acikMi = acikC.includes(link)
      return (
        <Box key={'cl-' + link} flexDirection="column">
          <Button
            key={'ct-' + link}
            plain
            onPress={() => update($, acikCikti, v => (v.includes(link) ? v.filter(x => x !== link) : [...v, link].slice(-60)))}
          >
            <Text dimColor>
              {acikMi ? '▾' : '▸'} {y.ciktilar} · {cs.length}
            </Text>
          </Button>
          {acikMi
            ? cs.map(c => (
                <Box key={'c-' + c.yol} flexDirection="row" gap={1} paddingLeft={2}>
                  <Button key={'ca-' + c.yol} plain onPress={() => dosyaAc($, c, false, y)}>
                    <Text color={c.tur === 'artifact' ? '#6aa6ff' : c.tur === 'kod' ? undefined : '#ff8a3d'} dimColor={c.tur === 'kod'} underline>
                      {c.ad}
                    </Text>
                  </Button>
                  <Text dimColor>{saat(c.zaman)}</Text>
                  {c.tur !== 'artifact' ? (
                    <Button key={'ck-' + c.yol} plain onPress={() => dosyaAc($, c, true, y)}>
                      <Text dimColor underline>{y.klasorde}</Text>
                    </Button>
                  ) : null}
                </Box>
              ))
            : null}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text dimColor>
            {saat(p.uretildi)} · {y.ozet(say('bende'), say('calisiyor'))}
          </Text>
          <Button key="yenile" onPress={() => yenile($)}>
            {y.yenile}
          </Button>
          <Button key="sessiz" onPress={() => update($, sessizAcik, v => !v)}>
            {acik ? y.gizle : `${y.goster} (${say('sessiz') + say('arsiv')})`}
          </Button>
        </Box>
        {p.hata ? <Text color="red">{y.hata} {p.hata}</Text> : null}
        {SIRA.filter(d => (d !== 'sessiz' && d !== 'arsiv') || acik).map(d => {
          const grup = p.satirlar.filter(s => s.durum === d)
          if (!grup.length) return null
          return (
            <Box key={d} flexDirection="column">
              <Text bold>
                {y[d]} ({grup.length})
              </Text>
              {grup.map(s => {
                const cs = cMap.get(s.link) ?? []
                return (
                  <Box key={s.id} flexDirection="column" paddingLeft={1}>
                    <Button key={'ac-' + s.id} plain onPress={() => oturumuAc($, s.link, y)}>
                      <Text color={RENK[d]} weight="bold" underline>
                        {s.baslik}
                      </Text>
                      <Text dimColor> · {saat(s.son)}</Text>
                    </Button>
                    <Text>{s.metin}</Text>
                    {s.sende ? <Text color="yellow">{y.sende} {s.sende}</Text> : null}
                    {s.not ? <Text dimColor>{y.not} {s.not}</Text> : null}
                    {s.arka ? <Text dimColor>{y.arka(s.arka)}</Text> : null}
                    {cs.length ? ciktiListesi(s.link, cs) : null}
                  </Box>
                )
              })}
            </Box>
          )
        })}
        {acik && arsiv.length ? (
          <Box key="arsiv" flexDirection="column">
            <Text bold>
              {y.arsivCikti} ({arsiv.length})
            </Text>
            {arsiv.map(([link, cs]) => (
              <Box key={'ar-' + link} flexDirection="column" paddingLeft={1}>
                <Button key={'aa-' + link} plain onPress={() => oturumuAc($, link, y)}>
                  <Text dimColor weight="bold" underline>
                    {cs[0].oturumBaslik}
                  </Text>
                </Button>
                {ciktiListesi(link, cs)}
              </Box>
            ))}
          </Box>
        ) : null}
      </Box>
    )
  })
}
