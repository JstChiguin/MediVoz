(function () {
  const DISTANCIA_MINIMA = 300;
  const MARGEN_LIBRE = 4;
  const ANCHO_AMPLIO = 960;
  const SELECTOR_OCUPADO = [
    'button:not(.navegacion-boton)', 'input', 'select', 'textarea', 'a[href]', '[contenteditable="true"]', 'svg',
    '.wave', '.brand-icon', '.history-item', '.aviso-cifrado', '.consentimiento-motor', '.sugerencias',
    '.guia-invitacion', 'pie-profesional p', '.pie__contacto > *', 'firma-medivoz', '.toast.show'
  ].join(', ');

  const contenedor = document.createElement('nav');
  contenedor.className = 'navegacion-flotante';
  contenedor.setAttribute('aria-label', 'Desplazamiento de la página');
  const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)');
  const punteroTactil = window.matchMedia('(pointer: coarse)');

  function crearBoton(clase, etiqueta, simbolo, destino) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'navegacion-boton ' + clase;
    boton.title = etiqueta;
    boton.setAttribute('aria-label', etiqueta);
    boton.hidden = true;
    const icono = document.createElement('span');
    icono.setAttribute('aria-hidden', 'true');
    icono.textContent = simbolo;
    boton.appendChild(icono);
    boton.addEventListener('click', () => {
      window.scrollTo({ top: destino(), behavior: movimientoReducido.matches ? 'auto' : 'smooth' });
    });
    contenedor.appendChild(boton);
    return boton;
  }

  const botonSubir = crearBoton('navegacion-boton--subir', 'Ir al inicio', '↑', () => 0);
  const botonBajar = crearBoton('navegacion-boton--bajar', 'Ir al final', '↓', () => document.documentElement.scrollHeight);
  document.body.appendChild(contenedor);

  function cruza(rectangulo, zona) {
    return rectangulo.width > 0 && rectangulo.height > 0
      && rectangulo.left < zona.right + MARGEN_LIBRE && rectangulo.right > zona.left - MARGEN_LIBRE
      && rectangulo.top < zona.bottom + MARGEN_LIBRE && rectangulo.bottom > zona.top - MARGEN_LIBRE;
  }

  function seVe(elemento) {
    return elemento.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }

  function zonaOcupada(zona) {
    const hayElemento = [...document.querySelectorAll(SELECTOR_OCUPADO)]
      .some((elemento) => cruza(elemento.getBoundingClientRect(), zona) && seVe(elemento));
    if (hayElemento) return true;
    const recorrido = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const tramo = document.createRange();
    for (let nodo = recorrido.nextNode(); nodo; nodo = recorrido.nextNode()) {
      const padre = nodo.parentElement;
      if (!nodo.textContent.trim() || contenedor.contains(padre) || padre.closest('.toast:not(.show)')) continue;
      tramo.selectNodeContents(nodo);
      if ([...tramo.getClientRects()].some((rectangulo) => cruza(rectangulo, zona)) && seVe(padre)) return true;
    }
    return false;
  }

  function escribiendoConTeclado() {
    const activo = document.activeElement;
    const editable = activo && (activo.isContentEditable || activo.matches('input:not([type="checkbox"]), textarea'));
    return Boolean(editable) && (punteroTactil.matches || window.innerWidth < ANCHO_AMPLIO);
  }

  function actualizar() {
    const bloqueada = document.body.classList.contains('guia-abierta')
      || Boolean(document.querySelector('.medicos-fondo:not([hidden])'))
      || escribiendoConTeclado();
    const maximo = document.documentElement.scrollHeight - window.innerHeight;
    const conFoco = document.activeElement;
    const estados = [
      [botonSubir, !bloqueada && window.scrollY > DISTANCIA_MINIMA],
      [botonBajar, !bloqueada && maximo - window.scrollY > DISTANCIA_MINIMA]
    ];
    estados.forEach(([boton, util]) => {
      boton.hidden = !util;
      if (util) boton.hidden = zonaOcupada(boton.getBoundingClientRect());
    });
    if (contenedor.contains(conFoco) && conFoco.hidden) {
      const alternativa = [botonSubir, botonBajar].find((boton) => !boton.hidden);
      if (alternativa) alternativa.focus({ preventScroll: true });
    }
  }

  let pendiente = false;
  function programar() {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => {
      pendiente = false;
      actualizar();
    });
  }

  window.addEventListener('scroll', programar, { passive: true });
  window.addEventListener('resize', programar);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', programar);
  document.addEventListener('focusin', programar);
  document.addEventListener('focusout', programar);
  document.addEventListener('transitionend', programar);
  new MutationObserver((cambios) => {
    if (cambios.some((cambio) => !contenedor.contains(cambio.target))) programar();
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  new ResizeObserver(programar).observe(document.body);
  programar();
})();
