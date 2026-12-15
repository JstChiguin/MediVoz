(function () {
  const ETIQUETA_FIRMA = 'firma-medivoz';

  function crearTexto(clase, texto) {
    const elemento = document.createElement('span');
    elemento.className = clase;
    elemento.textContent = texto;
    return elemento;
  }

  class FirmaMediVoz extends HTMLElement {
    connectedCallback() {
      const { firma, version } = window.MEDIVOZ_CONFIG;
      this.replaceChildren(
        crearTexto('firma-medivoz__autor', firma),
        crearTexto('firma-medivoz__version', 'v' + version)
      );
    }
  }

  if (!customElements.get(ETIQUETA_FIRMA)) {
    customElements.define(ETIQUETA_FIRMA, FirmaMediVoz);
  }

  function asegurarFirmaUnica() {
    const firmas = document.querySelectorAll(ETIQUETA_FIRMA);
    if (!firmas.length) {
      document.body.appendChild(document.createElement(ETIQUETA_FIRMA));
      return;
    }
    for (let i = 1; i < firmas.length; i++) firmas[i].remove();
  }

  asegurarFirmaUnica();
  new MutationObserver(asegurarFirmaUnica).observe(document.body, { childList: true });
})();
