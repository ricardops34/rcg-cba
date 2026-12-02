/**
 * Versão da aplicação web: a tag da imagem gerada pelo publish.ps1
 * (`yyyy.MM.dd-HHmm`), embutida no build. Fora da imagem publicada
 * (dev, build local sem o argumento) não há tag.
 */
export const VERSAO_APP =
  process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "desenvolvimento";
