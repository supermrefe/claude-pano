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
// Optional pano_ayar.json in the data folder: { "dil": "tr" | "en", "ciktiGun": 3 }
//   node pano.mjs --open-file <path>   open a listed output file (--reveal <path> shows it in its folder)
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'

const VERI = process.env.PANO_DIR || path.join(os.homedir(), '.claude', 'pano')
const ETIKET = path.join(VERI, 'pano_etiket.json')
const AYAR = (() => { try { return JSON.parse(fs.readFileSync(path.join(VERI, 'pano_ayar.json'), 'utf8')) } catch { return {} } })()
const ONBELLEK = path.join(VERI, 'pano_cikti_onbellek.json')
const CIKTI_GUN = Number(AYAR.ciktiGun) || 3 // how many days of outputs to list
const ARSIV_GUN = Number(AYAR.arsivGun) || 7 // archived sessions from this many days show under "archived"
const YENI_SAAT = Number(AYAR.yeniSaat) || 6 // sessions that finished within this many hours show as "just finished"
const CIKTI_EN_COK = 150

function kayitKoku() {
  if (process.env.PANO_SESSIONS_DIR) return process.env.PANO_SESSIONS_DIR
  if (process.platform === 'win32')
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude', 'claude-code-sessions')
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions')
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude', 'claude-code-sessions')
}

function dilSec() {
  const d = (process.env.PANO_LANG || AYAR.dil || Intl.DateTimeFormat().resolvedOptions().locale || 'en').slice(0, 2).toLowerCase()
  return d === 'tr' ? 'tr' : 'en'
}
const DIL = dilSec()

const METIN = {
  tr: {
    bende: 'Bende bekleyen', yarim: 'Yarım kalan', calisiyor: 'Çalışıyor',
    baskasinda: 'Başkasında bekleyen', yeni: 'Yeni biten', sessiz: 'Sessiz / tamamlandı', arsiv: 'Arşivlenen', arsivNot: 'yalnız uygulamada listelenir',
    ozetYok: '(henüz özet yok)', yalnizEn: ' (yalnız İngilizce özet var)',
    onay: 'Onay / karar listesi: ', onayBekliyor: 'Onay bekliyor', sende: 'Sende:', pano: 'Pano', ciktilar: 'Son çıktılar',
  },
  en: {
    bende: 'Waiting on me', yarim: 'Interrupted', calisiyor: 'Working',
    baskasinda: 'Waiting on others', yeni: 'Just finished', sessiz: 'Quiet / done', arsiv: 'Archived', arsivNot: 'listed in the app only',
    ozetYok: '(no summary yet)', yalnizEn: '',
    onay: 'Approval / decision items: ', onayBekliyor: 'Awaiting approval', sende: 'Your move:', pano: 'Pano', ciktilar: 'Recent outputs',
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

// A turn that only wrote a handover note or found nothing to do is housekeeping, not news:
// such a session goes straight to "quiet" instead of "just finished".
const RUTIN = /\bDEVIR(\.md)?\b|devir belgesi|\bzaten (kapal|g[öo]nderil|birle[sş]|yap[ıi]l)|yap[ıi]lacak ba[sş]ka bir [sş]ey kalmad|yeni [^.]{0,25}(mesaj|e-?posta|mail)[ıi]? yok/i

const SIRA = { bende: 0, yarim: 1, calisiyor: 2, baskasinda: 3, yeni: 4, sessiz: 5, arsiv: 6 }

function satirYap(o, etiket) {
  const pts = o.postTurnSummary && o.postTurnSummaryFor && o.postTurnSummaryFor === o.lastAssistantUuid ? o.postTurnSummary : null
  const rapor = o.lastTurnReport || ''
  const tw = o.turnWrapUp && (!rapor || rapor.startsWith(String(o.turnWrapUp.description || '').slice(0, 40))) ? o.turnWrapUp : null
  const taze = Date.now() - (o.lastActivityAt || 0) < 20 * 60 * 1000
  const calisiyor = taze && (!!o.turnOpenAt || (o.latestUserFrameAt || 0) > (o.lastTurnEdgeAt || 0) + 1000)
  // The app's summary often marks a stop as "blocked" with a needs_action for you but no
  // asks_user flag (a wrap_up question, a file to review). That is still waiting on you,
  // unless the action is only someone else's (e.g. it starts with the Hoca, without you).
  const naMetin = pts?.status_category === 'blocked' ? String(pts.needs_action || '') : ''
  const naBaska = !!naMetin && /^\s*Hoca('?(dan|ya|ye)\b|:)/i.test(naMetin) && !/Barlas|\bsen\b|kendin/i.test(naMetin)
  const soruyor = !!(o.standingAsk || pts?.asks_user || tw?.asksUser || (naMetin && !naBaska))
  const yarim = !!(o.interruptedAwaitingPerson || o.lastTurnCutShort)
  const tumMetin = [rapor, tw?.description, tw?.needsUser, pts?.status_detail, pts?.needs_action].filter(Boolean).join(' ⏎ ')
  const hk = onayListesi(tumMetin)
  const baska = naBaska ? naMetin.slice(0, 120) : baskasinda([tw?.description, rapor].filter(Boolean).join(' ⏎ '))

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
    // Remote Control id: opens the same session from a phone (claude.ai/code).
    uzak: [...(o.bridgeSessionIds || [])].reverse().find(x => /^session_[A-Za-z0-9]+$/.test(x)) || null,
    durum,
    metin,
    sende,
    not,
    son: o.lastActivityAt || 0,
    ebeveyn: o.spawnedFrom?.sessionId || null,
    rutin: RUTIN.test(tumMetin),
    elle: !!etiket?.durum, // a manual tag that is still in force (stale tags were dropped above)
  }
}

// ---------- Recent outputs ----------
// Files a session wrote (Write), sent to you (SendUserFile) or linked in its last report,
// plus the artifacts it published. Transcripts are read incrementally (byte offsets cached).

function projeKoku() {
  return process.env.PANO_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects')
}

function transkriptHaritasi() {
  const harita = new Map()
  const kok = projeKoku()
  if (!fs.existsSync(kok)) return harita
  for (const d of fs.readdirSync(kok)) {
    const pd = path.join(kok, d)
    let ic
    try { ic = fs.readdirSync(pd) } catch { continue }
    for (const f of ic) if (f.endsWith('.jsonl')) harita.set(f.slice(0, -6), path.join(pd, f))
  }
  return harita
}

const ATLA = /[\\/](AppData[\\/]Local[\\/]Temp|node_modules|\.git|\.claude[\\/]projects|scratchpad)[\\/]/i
const UZANTI = /\.(docx?|pptx?|xlsx?|csv|pdf|md|txt|html?|png|jpe?g|gif|svg|webp|mp4|mov|mp3|wav|m4a|srt|zip|json|ya?ml|py|r|mjs|js|ts|tsx|css|tex|bib|ris|apk|epub)$/i

const KOD = /\.(py|r|mjs|js|ts|tsx|css|json|ya?ml)$/i

function yolTemiz(p) {
  if (typeof p !== 'string' || p.length > 400) return ''
  let y = p.trim().replace(/^file:\/\/\/?/, '')
  if (/^\/[a-z]\//i.test(y)) y = y[1] + ':' + y.slice(2) // /c/Users → C:/Users
  y = path.normalize(y)
  return path.isAbsolute(y) ? y : ''
}

// Read only from the launching tool's own structured result, never from text a command printed.
const ARKA_BASLA = [
  /"backgroundTaskId":"([A-Za-z0-9_-]+)"/g,
  /"status":"async_launched"[^{}]*?"(?:taskId|agentId)":"([A-Za-z0-9_-]+)"/g,
  /"toolUseResult":\[\{"type":"text","text":"MCP tool .{0,200}?was moved to the background as task ([A-Za-z0-9_-]+)/g,
]
const ARKA_BITTI = /<task-id>([A-Za-z0-9_-]+)<\/task-id>(?:(?!<task-id>).){0,2000}?<status>(completed|failed|killed|stopped)<\/status>/g
const ARKA_DURDU = /"toolUseResult":\{"message":"Successfully stopped task: ([A-Za-z0-9_-]+)/g
function arkaIzle(satir, arka) {
  let zaman = 0
  const zamanAl = () => zaman || (zaman = Date.parse((satir.match(/"timestamp":"([^"]+)"/) || [])[1]) || Date.now())
  if (satir.includes('"tool_result"')) for (const r of ARKA_BASLA) for (const m of satir.matchAll(r)) arka[m[1]] = zamanAl()
  if (satir.includes('<task-id>')) for (const m of satir.matchAll(ARKA_BITTI)) delete arka[m[1]]
  // A job stopped with TaskStop sends no notice; its own result says so.
  if (satir.includes('"tool_result"')) for (const m of satir.matchAll(ARKA_DURDU)) delete arka[m[1]]
}

function transkriptOku(dosya, onceki) {
  let boy
  try { boy = fs.statSync(dosya).size } catch { return onceki }
  // arka: background jobs (shell commands, subagents, workflows) started and not yet reported done
  const kayit = onceki && onceki.boy <= boy && onceki.arkaV === 3 ? onceki : { boy: 0, ofset: 0, ogeler: [], arka: {}, arkaV: 3 }
  if (kayit.ofset >= boy) return kayit
  const fd = fs.openSync(dosya, 'r')
  try {
    const buf = Buffer.alloc(boy - kayit.ofset)
    fs.readSync(fd, buf, 0, buf.length, kayit.ofset)
    const son = buf.lastIndexOf(10)
    if (son < 0) return kayit
    const metin = buf.subarray(0, son + 1).toString('utf8')
    for (const satir of metin.split('\n')) {
      if (satir.includes('"tool_result"') || satir.includes('task-notification')) arkaIzle(satir, kayit.arka)
      if (!satir.includes('"tool_use"')) continue
      let o
      try { o = JSON.parse(satir) } catch { continue }
      const icerik = o?.message?.content
      if (!Array.isArray(icerik)) continue
      const zaman = Date.parse(o.timestamp) || 0
      for (const c of icerik) {
        if (c?.type !== 'tool_use' || !c.input) continue
        const ekle = (p, nasil) => { const y = yolTemiz(p); if (y) kayit.ogeler.push({ yol: y, zaman, nasil }) }
        if (c.name === 'Write' || c.name === 'NotebookEdit') ekle(c.input.file_path || c.input.notebook_path, 'yazdı')
        else if (c.name === 'SendUserFile' && Array.isArray(c.input.files)) for (const p of c.input.files) ekle(p, 'gönderdi')
      }
    }
    kayit.ofset += son + 1
    kayit.boy = boy
    if (kayit.ogeler.length > 400) kayit.ogeler = kayit.ogeler.slice(-400)
  } finally { fs.closeSync(fd) }
  return kayit
}

// Paths linked in the last report: [name](C:\...\x.docx), [name](relative.md), or bare C:\...\x.pdf
function rapordakiYollar(o) {
  const metin = [o.lastTurnReport, o.turnWrapUp?.description].filter(Boolean).join(' ')
  if (!metin) return []
  const out = new Set()
  for (const m of metin.matchAll(/\]\(([^)\s]+)\)/g)) {
    let y = decodeURIComponent(m[1].replace(/:\d+$/, ''))
    if (/^[a-z]+:\/\//i.test(y) && !/^file:/i.test(y)) continue
    if (!path.isAbsolute(y.replace(/^file:\/\/\/?/, '')) && o.cwd) y = path.join(o.cwd, y)
    const t = yolTemiz(y)
    if (t) out.add(t)
  }
  for (const m of metin.matchAll(/[A-Za-z]:\\[^\s"'`<>|*?]+?\.[A-Za-z0-9]{1,5}(?=[\s"'`)\],;]|$)/g)) {
    const t = yolTemiz(m[0])
    if (t) out.add(t)
  }
  return [...out]
}

// Background jobs older than this are assumed gone (the app may have restarted without a notice).
const ARKA_SAAT = 6
const ARKA_ACIK = new Map()

function ciktilarUret(kayitlar) {
  const sinir = Date.now() - CIKTI_GUN * 864e5
  const onbellek = okuJson(ONBELLEK, {})
  const yeniOnbellek = {}
  const harita = transkriptHaritasi()
  const bulunan = new Map()
  const ekle = (oge) => {
    const eski = bulunan.get(oge.anahtar)
    if (!eski || eski.zaman < oge.zaman) bulunan.set(oge.anahtar, oge)
  }
  for (const o of kayitlar) {
    if ((o.lastActivityAt || 0) < sinir) continue
    const oturum = { id: o.sessionId, baslik: o.title || '(untitled)', link: 'claude://claude.ai/epitaxy/' + o.sessionId }
    for (const a of o.publishedArtifacts || []) {
      if (!a?.url || !/^https:\/\/claude\.ai\//.test(a.url) || (a.updatedAt || 0) < sinir) continue
      ekle({ anahtar: a.url, tur: 'artifact', ad: a.title || 'Artifact', yol: a.url, klasor: '', zaman: a.updatedAt, nasil: 'yayımladı', ...oturumAlan(oturum) })
    }
    const ogeler = []
    for (const cli of new Set([o.cliSessionId, o.lastAssistantCliSessionId].filter(Boolean))) {
      const dosya = harita.get(cli)
      if (!dosya) continue
      const k = transkriptOku(dosya, onbellek[dosya])
      yeniOnbellek[dosya] = k
      ogeler.push(...k.ogeler)
      // Only jobs started after your last message keep a session working: a server or emulator
      // left running from an earlier turn is not work the session is still doing.
      const taban = Math.max(Date.now() - ARKA_SAAT * 36e5, (o.latestUserFrameAt || 0) - 1000)
      const acik = Object.values(k.arka || {}).filter(z => z > taban)
      if (acik.length) ARKA_ACIK.set(o.sessionId, (ARKA_ACIK.get(o.sessionId) || 0) + acik.length)
    }
    for (const y of rapordakiYollar(o)) ogeler.push({ yol: y, zaman: 0, nasil: 'rapor' })
    for (const g of ogeler) {
      if (ATLA.test(g.yol) || !UZANTI.test(g.yol)) continue
      let st
      try { st = fs.statSync(g.yol) } catch { continue }
      if (!st.isFile()) continue
      const zaman = Math.max(g.zaman || 0, g.nasil === 'rapor' ? st.mtimeMs : 0)
      if (zaman < sinir) continue
      ekle({ anahtar: g.yol.toLowerCase(), tur: KOD.test(g.yol) ? 'kod' : 'dosya', ad: path.basename(g.yol), yol: g.yol, klasor: path.dirname(g.yol), zaman, nasil: g.nasil, boyut: st.size, ...oturumAlan(oturum) })
    }
  }
  try { fs.mkdirSync(VERI, { recursive: true }); yazAtomik(ONBELLEK, JSON.stringify(yeniOnbellek)) } catch {}
  return [...bulunan.values()].map(({ anahtar, ...g }) => g).sort((a, b) => b.zaman - a.zaman).slice(0, CIKTI_EN_COK)
}
// A turn the app started itself (a background job's notice, another session's message) sets
// neither turnOpenAt nor latestUserFrameAt. The transcript still shows it: a message written
// after the last turn edge means the turn is open. Only fresh sessions are read, tail only.
let HARITA = null
const TUR_PAYI = 2000
function turSuruyor(o) {
  const kenar = o.lastTurnEdgeAt || 0
  if (!kenar || Date.now() - (o.lastActivityAt || 0) > 20 * 60 * 1000) return false
  HARITA = HARITA || transkriptHaritasi()
  const dosya = HARITA.get(o.lastAssistantCliSessionId || o.cliSessionId)
  if (!dosya) return false
  let son = 0
  try {
    const boy = fs.statSync(dosya).size
    const n = Math.min(boy, 262144)
    const b = Buffer.alloc(n)
    const fd = fs.openSync(dosya, 'r')
    try { fs.readSync(fd, b, 0, n, boy - n) } finally { fs.closeSync(fd) }
    for (const l of b.toString('utf8').split('\n')) {
      if (!/"type":"(assistant|user)"/.test(l)) continue
      const t = l.match(/"timestamp":"([^"]+)"[^"]*$/) || l.match(/"timestamp":"([^"]+)"/)
      const v = t ? Date.parse(t[1]) : 0
      if (v > son) son = v
    }
  } catch { return false }
  return son > kenar + TUR_PAYI && Date.now() - Math.max(son, o.lastActivityAt || 0) < 20 * 60 * 1000
}
function oturumAlan(o) { return { oturum: o.id, oturumBaslik: o.baslik, oturumLink: o.link } }

export function panoUret() {
  const etiketler = okuJson(ETIKET, {})
  const satirlar = []
  const hepsi = []
  const arsiv = []
  const arsivSinir = Date.now() - ARSIV_GUN * 864e5
  for (const k of kayitKlasorleri()) {
    for (const f of fs.readdirSync(k)) {
      if (!f.startsWith('local_') || !f.endsWith('.json')) continue
      const o = okuJson(path.join(k, f), null)
      if (!o || !o.sessionId) continue
      if (!(o.scheduledTaskId && !o.completedTurns)) hepsi.push(o)
      if (o.scheduledTaskId && !o.completedTurns) continue
      const et = etiketler[o.sessionId]
      if (et?.gizle) continue
      if (o.isArchived) {
        const ne = o.archiveSetAtMs || o.lastActivityAt || 0
        if (ne > arsivSinir) arsiv.push({ ...satirYap(o, null), durum: 'arsiv', sende: '', son: ne })
        continue
      }
      const s = satirYap(o, et)
      if (s.durum !== 'calisiyor' && turSuruyor(o)) { s.durum = 'calisiyor'; s.sende = '' }
      satirlar.push(s)
    }
  }
  let ciktilar = []
  try { ciktilar = ciktilarUret(hepsi) } catch (e) { ciktilar = [] }
  // A turn that ended while a background job still runs is still working.
  for (const s of satirlar) {
    const n = ARKA_ACIK.get(s.id)
    if (!n) continue
    s.arka = n
    if (s.durum === 'sessiz' || s.durum === 'baskasinda') { s.durum = 'calisiyor'; s.sende = '' }
  }
  // Quiet sessions that finished recently wait under "just finished" before they go quiet.
  const yeniSinir = Date.now() - YENI_SAAT * 36e5
  for (const s of satirlar) if (s.durum === 'sessiz' && s.son > yeniSinir && !s.elle && !s.rutin) s.durum = 'yeni'
  satirlar.sort((a, b) => SIRA[a.durum] - SIRA[b.durum] || b.son - a.son)
  satirlar.push(...arsiv.sort((a, b) => b.son - a.son))
  return { uretildi: Date.now(), dil: DIL, kok: kayitKoku(), satirlar, ciktilar, ciktiGun: CIKTI_GUN }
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
    // Archived sessions would drown the daily report: count them, list them in the app.
    if (d === 'arsiv') { out.push(`**${METIN.arsiv}** (${grup.length}) · ${METIN.arsivNot}`, ''); continue }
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
  if (p.ciktilar?.length) {
    out.push(`**${METIN.ciktilar}** (${p.ciktilar.length})`)
    for (const c of p.ciktilar.slice(0, 40)) {
      const hedef = c.tur === 'artifact' ? c.yol : 'file:///' + c.yol.replace(/\\/g, '/').replace(/ /g, '%20')
      out.push(`- [${c.ad}](${hedef}) · ${c.oturumBaslik} · ${saat(c.zaman)}`)
    }
  }
  return out.join('\n')
}

function yazAtomik(p, icerik) {
  const gecici = p + '.' + process.pid + '.tmp'
  fs.writeFileSync(gecici, icerik, 'utf8')
  fs.renameSync(gecici, p)
}

const LINK = /^(claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f-]+|https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+)$/
function oturumuAc(link) {
  if (!LINK.test(link || '')) { console.error('not a session or artifact link'); process.exit(2) }
  const [komut, arg] =
    process.platform === 'win32' ? ['explorer.exe', [link]] :
    process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]]
  execFile(komut, arg, () => process.exit(0))
}

// Opens only a file the board lists; programs and scripts are shown in their folder instead of run.
const CALISIR = /\.(exe|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|msi|msp|lnk|scr|hta|cpl|jar|py|pyw|sh|reg|url|appref-ms)$/i
function dosyayiAc(p, goster) {
  const y = yolTemiz(p)
  const liste = okuJson(path.join(VERI, 'pano.json'), {}).ciktilar || []
  if (!y || !liste.some(c => c.tur !== 'artifact' && c.yol.toLowerCase() === y.toLowerCase()) || !fs.existsSync(y)) {
    console.error('not a listed output'); process.exit(2)
  }
  const klasorde = goster || CALISIR.test(y)
  let komut, arg
  if (process.platform === 'win32') [komut, arg] = ['explorer.exe', klasorde ? ['/select,' + y] : [y]]
  else if (process.platform === 'darwin') [komut, arg] = ['open', klasorde ? ['-R', y] : [y]]
  else [komut, arg] = ['xdg-open', [klasorde ? path.dirname(y) : y]]
  execFile(komut, arg, () => process.exit(0))
}

const buDosya = path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const calistirildi = process.argv[1] && path.resolve(process.argv[1]) === buDosya
if (calistirildi) {
  const i = process.argv.indexOf('--open')
  const j = process.argv.indexOf('--open-file'), k = process.argv.indexOf('--reveal')
  if (i > 0) oturumuAc(process.argv[i + 1])
  else if (j > 0) dosyayiAc(process.argv[j + 1], false)
  else if (k > 0) dosyayiAc(process.argv[k + 1], true)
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
