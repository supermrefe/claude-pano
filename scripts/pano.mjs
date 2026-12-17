// Pano: a live board of your Claude desktop app's Code sessions.
// Reads the session records the Claude desktop app keeps on disk (read-only) and
// writes pano.json and pano.md to the data folder. Uses no model and no tokens.
//
//   node pano.mjs            write the files, print a one-line count
//   node pano.mjs --json     write the files, print the board as JSON
//   node pano.mjs --md       write the files, print the board as Markdown
//   node pano.mjs --open <claude://claude.ai/epitaxy/local_…>   open that session in the app
//
// Environment: PANO_DIR (data folder, default ~/.claude/pano), PANO_LANG (tr | en),
// PANO_SESSIONS_DIR (where the app keeps its session records, if not the default).
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'

const VERI = process.env.PANO_DIR || path.join(os.homedir(), '.claude', 'pano')
const ETIKET = path.join(VERI, 'pano_etiket.json')

function kayitKoku() {
  if (process.env.PANO_SESSIONS_DIR) return process.env.PANO_SESSIONS_DIR
  if (process.platform === 'win32')
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude', 'claude-code-sessions')
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions')
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude', 'claude-code-sessions')
}

function dilSec() {
  const d = (process.env.PANO_LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'en').slice(0, 2).toLowerCase()
  return d === 'tr' ? 'tr' : 'en'
}
const DIL = dilSec()

const METIN = {
  tr: {
    bende: 'Bende bekleyen', yarim: 'Yarım kalan', calisiyor: 'Çalışıyor',
    baskasinda: 'Başkasında bekleyen', sessiz: 'Sessiz / tamamlandı',
    ozetYok: '(henüz özet yok)', yalnizEn: ' (yalnız İngilizce özet var)',
    onay: 'Onay / karar listesi: ', onayBekliyor: 'Onay bekliyor', sende: 'Sende:', pano: 'Pano',
  },
  en: {
    bende: 'Waiting on me', yarim: 'Interrupted', calisiyor: 'Working',
    baskasinda: 'Waiting on others', sessiz: 'Quiet / done',
    ozetYok: '(no summary yet)', yalnizEn: '',
    onay: 'Approval / decision items: ', onayBekliyor: 'Awaiting approval', sende: 'Your move:', pano: 'Pano',
  },
}[DIL]

function kayitKlasorleri() {
  const kok = kayitKoku()
  const out = []
  if (!fs.existsSync(kok)) return out
  for (const a of fs.readdirSync(kok)) {
    const pa = path.join(kok, a)
    if (!fs.statSync(pa).isDirectory()) continue
    for (const b of fs.readdirSync(pa)) {
      const pb = path.join(pa, b)
      if (fs.statSync(pb).isDirectory()) out.push(pb)
    }
  }
  return out
}

function okuJson(p, yedek) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return yedek }
}

function ilkParca(s, n = 280) {
  if (!s) return ''
  let t = String(s).split(' ⏎ ')[0].replace(/\s+/g, ' ').trim()
  if (t.length > n) t = t.slice(0, n - 1).trimEnd() + '…'
  return t
}

// Turkish? (used only when PANO_LANG is tr: prefer the Turkish paragraph of a mixed report)
function turkceMi(s) {
  if (!s) return false
  if (/[ğüşıöçĞÜŞİÖÇ]/.test(s)) return true
  return /\b(ve|bir|için|yok|var|hazır|yazıldı|bekliyor|sende|mi|mı)\b/i.test(s)
}

// Split into paragraphs; pick the first in the board's language, else the first.
function parcaSec(...adaylar) {
  const parcalar = []
  for (const a of adaylar) {
    if (!a) continue
    for (const p of String(a).split(' ⏎ ')) {
      const t = p.replace(/^[-*#>\s]+/, '').trim()
      if (t.length > 8) parcalar.push(t)
    }
  }
  if (DIL === 'tr') return parcalar.find(turkceMi) || parcalar[0] || ''
  return parcalar[0] || ''
}

// Approval / decision lists still open? (H1–H11, K1–K13, R-H1…R-H11, "physician review" …)
const HK_ARALIK = /\b(R-)?([HK])(\d+)\s*(?:[–\-…]|\.\.\.)\s*(?:R-)?[HK]?(\d+)\b/g
const HK_SOZ = /hekim onay|klinik madde onay|physician (review|approval)|clinical items? await/i
const HK_BITTI = /onaylar[ıi]? (bitti|tamamland)|hepsi onayland|onay verildi|all approved|approvals? (done|complete)/i
function onayListesi(metin) {
  if (!metin || HK_BITTI.test(metin)) return ''
  const bulunan = new Set()
  for (const m of metin.matchAll(HK_ARALIK)) bulunan.add(`${m[1] || ''}${m[2]}${m[3]}–${m[1] || ''}${m[2]}${m[4]}`)
  if (bulunan.size) return METIN.onay + [...bulunan].slice(0, 4).join(', ')
  if (HK_SOZ.test(metin)) return METIN.onayBekliyor
  return ''
}

// Waiting on someone else? Only the start of the report is checked, so history does not mislead.
const BASKA = /(Hoca'?(ya|ye) (gitti|gönderildi|iletildi))|(yanıt|dönüş|cevap) (bekleniyor|gelmedi|yok)|Hoca'?dan .{0,50}(henüz|bekleniyor|gelmedi|yok)|editörde|hakemde|under review|with the editor|waiting (for|on) (a )?(reply|response|review)|no reply yet/i
function baskasinda(metin) {
  const bas = String(metin || '').slice(0, 600)
  const m = bas.match(BASKA)
  return m ? m[0] : ''
}

const SIRA = { bende: 0, yarim: 1, calisiyor: 2, baskasinda: 3, sessiz: 4 }

function satirYap(o, etiket) {
  const pts = o.postTurnSummary && o.postTurnSummaryFor && o.postTurnSummaryFor === o.lastAssistantUuid ? o.postTurnSummary : null
  const rapor = o.lastTurnReport || ''
  const tw = o.turnWrapUp && (!rapor || rapor.startsWith(String(o.turnWrapUp.description || '').slice(0, 40))) ? o.turnWrapUp : null
  const taze = Date.now() - (o.lastActivityAt || 0) < 20 * 60 * 1000
  const calisiyor = taze && (!!o.turnOpenAt || (o.latestUserFrameAt || 0) > (o.lastTurnEdgeAt || 0) + 1000)
  const soruyor = !!(o.standingAsk || pts?.asks_user || tw?.asksUser)
  const yarim = !!(o.interruptedAwaitingPerson || o.lastTurnCutShort)
  const tumMetin = [rapor, tw?.description, tw?.needsUser, pts?.status_detail, pts?.needs_action].filter(Boolean).join(' ⏎ ')
  const hk = onayListesi(tumMetin)
  const baska = baskasinda([tw?.description, rapor].filter(Boolean).join(' ⏎ '))

  let durum = calisiyor ? 'calisiyor' : yarim ? 'yarim' : soruyor || hk ? 'bende' : baska ? 'baskasinda' : 'sessiz'
  let metin = ilkParca(parcaSec(tw?.description, rapor, pts?.status_detail, pts?.needs_action))
  let sende = soruyor ? ilkParca(parcaSec(tw?.needsUser, pts?.needs_action), 200) : ''
  if (sende && sende === metin) sende = ''
  if (hk) sende = sende ? `${sende} · ${hk}` : hk
  if (durum === 'baskasinda') sende = ''
  if (!metin) metin = METIN.ozetYok
  if (DIL === 'tr' && !turkceMi(metin)) metin += METIN.yalnizEn

  let not = ''
  // A tag drops once the session moves after it was set: the row comes from the live report again.
  if (etiket && etiket.tarih && (o.lastActivityAt || 0) > etiket.tarih) etiket = null
  if (etiket) {
    if (etiket.durum && SIRA[etiket.durum] !== undefined && !calisiyor) durum = etiket.durum
    if (etiket.not) not = String(etiket.not)
    if (durum === 'baskasinda') sende = ''
  }
  return {
    id: o.sessionId,
    baslik: o.title || '(untitled)',
    link: 'claude://claude.ai/epitaxy/' + o.sessionId,
    durum,
    metin,
    sende,
    not,
    son: o.lastActivityAt || 0,
    ebeveyn: o.spawnedFrom?.sessionId || null,
  }
}

export function panoUret() {
  const etiketler = okuJson(ETIKET, {})
  const satirlar = []
  for (const k of kayitKlasorleri()) {
    for (const f of fs.readdirSync(k)) {
      if (!f.startsWith('local_') || !f.endsWith('.json')) continue
      const o = okuJson(path.join(k, f), null)
      if (!o || o.isArchived || !o.sessionId) continue
      if (o.scheduledTaskId && !o.completedTurns) continue
      const et = etiketler[o.sessionId]
      if (et?.gizle) continue
      satirlar.push(satirYap(o, et))
    }
  }
  satirlar.sort((a, b) => SIRA[a.durum] - SIRA[b.durum] || b.son - a.son)
  return { uretildi: Date.now(), dil: DIL, kok: kayitKoku(), satirlar }
}

function saat(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const p = n => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function mdYap(p) {
  const out = [`**${METIN.pano} · ${saat(p.uretildi)}**`, '']
  for (const d of Object.keys(SIRA)) {
    const grup = p.satirlar.filter(s => s.durum === d)
    if (!grup.length) continue
    out.push(`**${METIN[d]}** (${grup.length})`)
    for (const s of grup) {
      let l = `- [${s.baslik}](${s.link}): ${s.metin}`
      if (s.sende) l += ` **${METIN.sende}** ${s.sende}`
      if (s.not) l += ` _(${s.not})_`
      l += ` · ${saat(s.son)}`
      out.push(l)
    }
    out.push('')
  }
  return out.join('\n')
}

function yazAtomik(p, icerik) {
  const gecici = p + '.' + process.pid + '.tmp'
  fs.writeFileSync(gecici, icerik, 'utf8')
  fs.renameSync(gecici, p)
}

const LINK = /^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f-]+$/
function oturumuAc(link) {
  if (!LINK.test(link || '')) { console.error('not a session link'); process.exit(2) }
  const [komut, arg] =
    process.platform === 'win32' ? ['explorer.exe', [link]] :
    process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]]
  execFile(komut, arg, () => process.exit(0))
}

const buDosya = path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const calistirildi = process.argv[1] && path.resolve(process.argv[1]) === buDosya
if (calistirildi) {
  const i = process.argv.indexOf('--open')
  if (i > 0) oturumuAc(process.argv[i + 1])
  else {
    const p = panoUret()
    const md = mdYap(p)
    try {
      fs.mkdirSync(VERI, { recursive: true })
      yazAtomik(path.join(VERI, 'pano.json'), JSON.stringify(p, null, 1))
      yazAtomik(path.join(VERI, 'pano.md'), md)
    } catch (e) {
      console.error('could not write to ' + VERI + ': ' + e.message)
    }
    if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(p))
    else if (process.argv.includes('--md')) process.stdout.write(md)
    else {
      const say = {}
      for (const s of p.satirlar) say[s.durum] = (say[s.durum] || 0) + 1
      console.log('pano:', JSON.stringify(say), 'sessions from', p.kok)
    }
  }
}
