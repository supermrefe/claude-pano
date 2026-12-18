import { atom, read, update } from 'claude-code'
import type { Register, EngineInterface } from 'claude-code'

import type { Pano, PanoSatir, PanoCikti } from '../types'

const PANE = 'pano'
const ARALIK = 30_000

const veri = atom({ plugin: 'pano', key: 'veri' } as const, { uretildi: 0, satirlar: [] } as Pano, { shape: 'pano-1' })
const gorunum = atom({ plugin: 'pano', key: 'gorunum' } as const, 'oturum' as 'oturum' | 'cikti', { shape: 'gorunum-1' })
const sessizAcik = atom({ plugin: 'pano', key: 'sessizAcik' } as const, false, { shape: 'sessiz-1' })

type Durum = PanoSatir['durum']
const SIRA: Durum[] = ['bende', 'yarim', 'calisiyor', 'baskasinda', 'sessiz']

const YAZI = {
  tr: {
    bende: 'Bende bekleyen', yarim: 'Yarım kalan', calisiyor: 'Çalışıyor',
    baskasinda: 'Başkasında bekleyen', sessiz: 'Sessiz / tamamlandı',
    yenile: 'Yenile', gizle: 'Sessizleri gizle', goster: 'Sessizleri göster',
    sende: 'Sende:', not: 'Not:', hata: 'Okunamadı:', acilmadi: 'Oturum açılamadı',
    ozet: (b: number, c: number) => `${b} bende · ${c} çalışıyor`, acildi: 'Pano açıldı.',
    oturumlar: 'Oturumlar', ciktilar: 'Çıktılar', ciktiYok: 'Son günlerde çıktı yok.', klasorde: 'klasörde', dosyaAcilmadi: 'Dosya açılamadı',
  },
  en: {
    bende: 'Waiting on me', yarim: 'Interrupted', calisiyor: 'Working',
    baskasinda: 'Waiting on others', sessiz: 'Quiet / done',
    yenile: 'Refresh', gizle: 'Hide quiet', goster: 'Show quiet',
    sende: 'Your move:', not: 'Note:', hata: 'Could not read:', acilmadi: 'Could not open the session',
    ozet: (b: number, c: number) => `${b} waiting on me · ${c} working`, acildi: 'Pano opened.',
    oturumlar: 'Sessions', ciktilar: 'Outputs', ciktiYok: 'No recent outputs.', klasorde: 'folder', dosyaAcilmadi: 'Could not open the file',
  },
}

const RENK: Record<Durum, string> = {
  bende: '#ff6a00',
  yarim: '#e5484d',
  calisiyor: '#2f81f7',
  baskasinda: '#a371f7',
  sessiz: '#3fb68b',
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
    const gor = await read($, gorunum)
    const y = YAZI[p.dil === 'tr' ? 'tr' : 'en']
    const say = (d: Durum) => p.satirlar.filter(s => s.durum === d).length
    const ciktilar = (p.ciktilar ?? []).filter(c => c.tur !== 'kod').slice(0, 40)

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text dimColor>
            {saat(p.uretildi)} · {y.ozet(say('bende'), say('calisiyor'))}
          </Text>
          <Button key="yenile" onPress={() => yenile($)}>
            {y.yenile}
          </Button>
          <Button key="gorunum" onPress={() => update($, gorunum, v => (v === 'cikti' ? 'oturum' : 'cikti'))}>
            {gor === 'cikti' ? y.oturumlar : `${y.ciktilar} (${ciktilar.length})`}
          </Button>
          {gor === 'oturum' ? (
            <Button key="sessiz" onPress={() => update($, sessizAcik, v => !v)}>
              {acik ? y.gizle : `${y.goster} (${say('sessiz')})`}
            </Button>
          ) : null}
        </Box>
        {p.hata ? <Text color="red">{y.hata} {p.hata}</Text> : null}
        {gor === 'cikti' ? (
          ciktilar.length ? (
            <Box key="ciktilar" flexDirection="column">
              {ciktilar.map(c => (
                <Box key={'c-' + c.yol} flexDirection="column" paddingLeft={1}>
                  <Box flexDirection="row" gap={1}>
                    <Button key={'ca-' + c.yol} plain onPress={() => dosyaAc($, c, false, y)}>
                      <Text color={c.tur === 'artifact' ? '#6aa6ff' : '#ff8a3d'} weight="bold" underline>
                        {c.ad}
                      </Text>
                    </Button>
                    {c.tur !== 'artifact' ? (
                      <Button key={'ck-' + c.yol} plain onPress={() => dosyaAc($, c, true, y)}>
                        <Text dimColor underline>{y.klasorde}</Text>
                      </Button>
                    ) : null}
                  </Box>
                  <Button key={'co-' + c.yol} plain onPress={() => oturumuAc($, c.oturumLink, y)}>
                    <Text dimColor>
                      {c.oturumBaslik} · {saat(c.zaman)}
                    </Text>
                  </Button>
                </Box>
              ))}
            </Box>
          ) : (
            <Text dimColor>{y.ciktiYok}</Text>
          )
        ) : null}
        {gor === 'cikti' ? null : SIRA.filter(d => d !== 'sessiz' || acik).map(d => {
          const grup = p.satirlar.filter(s => s.durum === d)
          if (!grup.length) return null
          return (
            <Box key={d} flexDirection="column">
              <Text bold>
                {y[d]} ({grup.length})
              </Text>
              {grup.map(s => (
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
                </Box>
              ))}
            </Box>
          )
        })}
      </Box>
    )
  })
}
