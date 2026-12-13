/**
 * Abre a impressão do navegador para um PDF já baixado. Usa um quadro
 * escondido, e não uma aba nova: aberta depois da espera pela API, a aba é
 * barrada pelo bloqueador de pop-up.
 */
export function imprimirPdf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const quadro = document.createElement("iframe");
  quadro.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  quadro.onload = () => {
    quadro.contentWindow?.focus();
    quadro.contentWindow?.print();
  };
  quadro.src = url;
  document.body.appendChild(quadro);
  // O PDF precisa existir enquanto a janela de impressão estiver aberta.
  setTimeout(() => {
    quadro.remove();
    URL.revokeObjectURL(url);
  }, 10 * 60_000);
}
