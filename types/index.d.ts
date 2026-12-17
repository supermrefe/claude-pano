export type PanoSatir = {
  id: string
  baslik: string
  link: string
  durum: 'bende' | 'yarim' | 'calisiyor' | 'baskasinda' | 'sessiz'
  metin: string
  sende: string
  not: string
  son: number
  ebeveyn: string | null
}
export type Pano = { uretildi: number; dil?: "tr" | "en"; satirlar: PanoSatir[]; hata?: string }

declare module 'claude-code' {
  interface PluginState {
    pano: { veri: Shaped<Pano>; sessizAcik: Shaped<boolean> }
  }
}
