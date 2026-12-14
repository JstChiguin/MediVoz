(function () {
  const CLAVE_PREFERENCIA = 'mediVozGuia';
  const VERSION_GUIA = '1';
  const CLASE_RESALTADO = 'guia-resaltado';
  const SELECTOR_CONTENIDO = 'header, .card, pie-profesional, .aviso-uso, .guia-invitacion, .navegacion-flotante';
  const PASOS = [
    {
      titulo: 'Profesional y paciente',
      texto: 'Elige el profesional, o regístralo con ⚙️, y escribe el nombre del paciente. Se guardan solo en este navegador.',
      objetivos: ['.doctor-bar']
    },
    {
      titulo: 'Motor de voz y privacidad',
      texto: 'Con «IA local» tu voz se transcribe en tu equipo y no sale de él. Con «Chrome», tu voz puede enviarse a servicios externos, como los de Google, y deberás aceptarlo antes.',
      objetivos: ['.selector-motor', '#avisoMotor']
    },
    {
      titulo: 'Dictado',
      texto: 'Pulsa el micrófono para empezar y vuelve a pulsarlo para terminar. La primera vez, la IA local descarga unos 135 MB.',
      objetivos: ['.mic-ring', '#micStatus']
    },
    {
      titulo: 'Edición y revisión',
      texto: 'Puedes corregir el texto. «Revisar» sugiere posibles errores y «Diccionario» agrega tus términos. Revisa siempre la transcripción.',
      objetivos: ['#transcriptBox', '#revisarBtn', '#abrirDiccionarioBtn']
    },
    {
      titulo: 'Guardar y copiar',
      texto: '«Guardar» agrega el dictado al historial y «Copiar» lo lleva al portapapeles.',
      objetivos: ['#copyBtn', '#saveBtn']
    },
    {
      titulo: 'Historial cifrado',
      texto: 'El cifrado es opcional: actívalo en «Seguridad» con una contraseña. Si la pierdes, no podrás recuperar el historial cifrado.',
      objetivos: ['#abrirSeguridadBtn', '#avisoCifrado']
    },
    {
      titulo: 'Exportación',
      texto: 'Cada registro se puede exportar a Word, «Imprimir Todo» imprime el historial y en «Seguridad» puedes exportar una copia JSON.',
      objetivos: ['.history-section']
    }
  ];

  function crear(etiqueta, clase, texto) {
    const elemento = document.createElement(etiqueta);
    elemento.className = clase;
    if (texto) elemento.textContent = texto;
    return elemento;
  }

  function crearBoton(clase, texto, alPulsar) {
    const boton = crear('button', clase, texto);
    boton.type = 'button';
    boton.addEventListener('click', alPulsar);
    return boton;
  }

  function preferenciaGuardada() {
    try {
      return localStorage.getItem(CLAVE_PREFERENCIA) === VERSION_GUIA;
    } catch (_) {
      return false;
    }
  }

  function guardarPreferencia() {
    try {
      localStorage.setItem(CLAVE_PREFERENCIA, VERSION_GUIA);
    } catch (_) {
      return;
    }
  }

  const botonAyuda = document.getElementById('ayudaBtn');
  const botonMicrofono = document.getElementById('micBtn');
  let indice = 0;
  let abierta = false;
  let focoPrevio = null;
  let desplazamientoPrevio = 0;
  let invitacion = null;

  const fondo = crear('div', 'guia-fondo');
  fondo.hidden = true;

  const ficha = crear('div', 'guia-ficha');
  ficha.hidden = true;
  ficha.setAttribute('role', 'dialog');
  ficha.setAttribute('aria-modal', 'true');
  ficha.setAttribute('aria-labelledby', 'guiaTitulo');
  ficha.setAttribute('aria-describedby', 'guiaTexto');

  const contenido = crear('div', 'guia-contenido');
  contenido.setAttribute('aria-live', 'polite');
  const progreso = crear('p', 'guia-progreso');
  const titulo = crear('h2', 'guia-titulo');
  titulo.id = 'guiaTitulo';
  const texto = crear('p', 'guia-texto');
  texto.id = 'guiaTexto';
  contenido.append(progreso, titulo, texto);

  const botonOmitir = crearBoton('btn-sm guia-omitir', 'Omitir', () => cerrar());
  const botonAtras = crearBoton('btn-sm guia-atras', 'Atrás', () => mostrarPaso(indice - 1));
  const botonSiguiente = crearBoton('btn-sm primary guia-siguiente', 'Siguiente', () => mostrarPaso(indice + 1));
  const botonFinalizar = crearBoton('btn-sm primary guia-finalizar', 'Finalizar', () => cerrar());
  const acciones = crear('div', 'guia-acciones');
  acciones.append(botonOmitir, botonAtras, botonSiguiente, botonFinalizar);
  ficha.append(contenido, acciones);
  document.body.append(fondo, ficha);

  function quitarResaltado() {
    document.querySelectorAll('.' + CLASE_RESALTADO).forEach((elemento) => elemento.classList.remove(CLASE_RESALTADO));
  }

  function mostrarPaso(nuevo) {
    indice = Math.min(Math.max(nuevo, 0), PASOS.length - 1);
    const paso = PASOS[indice];
    const esUltimo = indice === PASOS.length - 1;
    progreso.textContent = 'Paso ' + (indice + 1) + ' de ' + PASOS.length;
    titulo.textContent = paso.titulo;
    texto.textContent = paso.texto;
    botonAtras.disabled = indice === 0;
    botonSiguiente.hidden = esUltimo;
    botonFinalizar.hidden = !esUltimo;
    quitarResaltado();
    const objetivos = paso.objetivos.map((selector) => document.querySelector(selector)).filter(Boolean);
    objetivos.forEach((elemento) => elemento.classList.add(CLASE_RESALTADO));
    if (objetivos.length) {
      const masAlto = Math.min(...objetivos.map((elemento) => elemento.getBoundingClientRect().top));
      window.scrollTo(0, Math.max(0, masAlto + window.scrollY - 16));
    }
    if (!ficha.contains(document.activeElement) || document.activeElement.hidden || document.activeElement.disabled) {
      (esUltimo ? botonFinalizar : botonSiguiente).focus({ preventScroll: true });
    }
  }

  function bloquearContenido(bloqueado) {
    document.querySelectorAll(SELECTOR_CONTENIDO).forEach((elemento) => { elemento.inert = bloqueado; });
    document.body.classList.toggle('guia-abierta', bloqueado);
  }

  function microfonoOcupado() {
    return botonMicrofono.classList.contains('recording') || botonMicrofono.disabled;
  }

  function quitarInvitacion() {
    if (!invitacion) return;
    invitacion.remove();
    invitacion = null;
  }

  function abrir() {
    if (abierta || microfonoOcupado() || document.querySelector('.medicos-fondo:not([hidden])')) return;
    abierta = true;
    focoPrevio = document.activeElement === document.body ? botonAyuda : document.activeElement;
    desplazamientoPrevio = window.scrollY;
    fondo.hidden = false;
    ficha.hidden = false;
    bloquearContenido(true);
    mostrarPaso(0);
    botonSiguiente.focus({ preventScroll: true });
  }

  function cerrar() {
    if (!abierta) return;
    abierta = false;
    guardarPreferencia();
    quitarResaltado();
    quitarInvitacion();
    fondo.hidden = true;
    ficha.hidden = true;
    bloquearContenido(false);
    window.scrollTo(0, desplazamientoPrevio);
    const destino = focoPrevio && focoPrevio.isConnected ? focoPrevio : botonAyuda;
    destino.focus({ preventScroll: true });
  }

  function crearInvitacion() {
    invitacion = crear('aside', 'guia-invitacion');
    invitacion.setAttribute('aria-label', 'Guía de MediVoz');
    const verGuia = crearBoton('btn-sm primary guia-ver', 'Comenzar guía', abrir);
    const ahoraNo = crearBoton('btn-sm guia-ahora-no', 'Ahora no', () => {
      guardarPreferencia();
      quitarInvitacion();
      botonAyuda.focus({ preventScroll: true });
    });
    const botones = crear('div', 'guia-invitacion__botones');
    botones.append(verGuia, ahoraNo);
    invitacion.append(crear('p', 'guia-invitacion__texto', '¿Primera vez en MediVoz? Conoce sus funciones en 7 pasos.'), botones);
    document.querySelector('.card').before(invitacion);
  }

  function actualizarDisponibilidad() {
    botonAyuda.disabled = microfonoOcupado();
    const verGuia = invitacion && invitacion.querySelector('.guia-ver');
    if (verGuia) verGuia.disabled = botonAyuda.disabled;
  }

  document.addEventListener('keydown', (evento) => {
    if (!abierta) return;
    if (evento.key === 'Escape') {
      evento.preventDefault();
      cerrar();
      return;
    }
    if (evento.key !== 'Tab') return;
    const disponibles = [...acciones.children].filter((boton) => !boton.hidden && !boton.disabled);
    const actual = disponibles.indexOf(document.activeElement);
    const paso = evento.shiftKey ? -1 : 1;
    const siguiente = actual < 0 ? 0 : (actual + paso + disponibles.length) % disponibles.length;
    evento.preventDefault();
    disponibles[siguiente].focus({ preventScroll: true });
  });

  botonAyuda.addEventListener('click', abrir);
  new MutationObserver(actualizarDisponibilidad).observe(botonMicrofono, { attributes: true, attributeFilter: ['class', 'disabled'] });
  if (!preferenciaGuardada()) crearInvitacion();
  actualizarDisponibilidad();
})();
