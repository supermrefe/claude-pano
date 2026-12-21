export type PanoSatir = {
  id: string
  baslik: string
  link: string
  durum: 'bende' | 'yarim' | 'calisiyor' | 'baskasinda' | 'yeni' | 'sessiz' | 'arsiv'
  metin: string
  sende: string
  not: string
  son: number
  ebeveyn: string | null
  uzak?: string | null
  arka?: number
  elle?: boolean
}
export type PanoCikti = {
  tur: 'dosya' | 'kod' | 'artifact'
  ad: string
  yol: string
  klasor: string
  zaman: number
  nasil: string
  boyut?: number
  oturum: string
  oturumBaslik: string
  oturumLink: string
}
export type Pano = {
  uretildi: number
  dil?: 'tr' | 'en'
  satirlar: PanoSatir[]
  ciktilar?: PanoCikti[]
  ciktiGun?: number
  hata?: string
}

declare module 'claude-code' {
  interface PluginState {
    pano: { veri: Shaped<Pano>; sessizAcik: Shaped<boolean>; acikCikti: Shaped<string[]> }
  }
}
