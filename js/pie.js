(function () {
  const ETIQUETA = 'pie-profesional';
  const ESPACIO_SVG = 'http://www.w3.org/2000/svg';
  const DURACION_CONFIRMACION = 2500;
  const TRAZO_COPIAR = 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1';
  const TRAZO_LISTO = 'M5 13l4 4L19 7';

  function crear(etiqueta, clase, texto) {
    const elemento = document.createElement(etiqueta);
    elemento.className = clase;
    if (texto) elemento.textContent = texto;
    return elemento;
  }

  function crearIcono() {
    const icono = document.createElementNS(ESPACIO_SVG, 'svg');
    icono.setAttribute('viewBox', '0 0 24 24');
    icono.setAttribute('aria-hidden', 'true');
    icono.setAttribute('focusable', 'false');
    icono.appendChild(document.createElementNS(ESPACIO_SVG, 'path')).setAttribute('d', TRAZO_COPIAR);
    return icono;
  }

  function seleccionar(elemento) {
    const seleccion = window.getSelection();
    seleccion.removeAllRanges();
    const rango = document.createRange();
    rango.selectNodeContents(elemento);
    seleccion.addRange(rango);
  }

  class PieProfesional extends HTMLElement {
    connectedCallback() {
      const { nombre, correo, portafolio } = window.MEDIVOZ_CONFIG;

      const autoria = crear('p', 'pie__autoria', '© ' + new Date().getFullYear() + ' · ' + nombre);

      const enlaceCorreo = crear('a', 'pie__correo', correo);
      enlaceCorreo.href = 'mailto:' + correo;

      const boton = crear('button', 'pie__copiar');
      boton.type = 'button';
      boton.title = 'Copiar correo';
      boton.setAttribute('aria-label', 'Copiar correo');
      const icono = crearIcono();
      boton.appendChild(icono);

      const estado = crear('span', 'pie__estado');
      estado.setAttribute('role', 'status');

      let temporizador;
      const confirmar = (mensaje, copiado) => {
        clearTimeout(temporizador);
        estado.textContent = mensaje;
        boton.classList.toggle('pie__copiar--listo', copiado);
        icono.firstChild.setAttribute('d', copiado ? TRAZO_LISTO : TRAZO_COPIAR);
        temporizador = setTimeout(() => {
          estado.textContent = '';
          boton.classList.remove('pie__copiar--listo');
          icono.firstChild.setAttribute('d', TRAZO_COPIAR);
        }, DURACION_CONFIRMACION);
      };

      boton.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(correo);
          confirmar('Correo copiado', true);
        } catch (error) {
          seleccionar(enlaceCorreo);
          confirmar('No se pudo copiar. Correo seleccionado', false);
        }
      });

      const grupoCorreo = crear('span', 'pie__grupo-correo');
      grupoCorreo.append(enlaceCorreo, boton, estado);

      const separador = crear('span', 'pie__separador');
      separador.setAttribute('aria-hidden', 'true');

      const enlacePortafolio = crear('a', 'pie__portafolio', 'Ver portafolio ↗');
      enlacePortafolio.href = portafolio;
      enlacePortafolio.target = '_blank';
      enlacePortafolio.rel = 'noopener noreferrer';

      const contacto = crear('div', 'pie__contacto');
      contacto.append(crear('span', 'pie__pregunta', '¿Necesitas una aplicación?'), grupoCorreo, separador, enlacePortafolio);

      const pie = crear('footer', 'pie');
      pie.append(autoria, contacto);
      this.replaceChildren(pie);
    }
  }

  if (!customElements.get(ETIQUETA)) {
    customElements.define(ETIQUETA, PieProfesional);
  }
})();
