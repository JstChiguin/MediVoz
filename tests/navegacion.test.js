const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Navegador, esperar } = require('./ayudas/navegador');
const { iniciarServidor } = require('./servidor-estatico');
const { SIMULACIONES_BASE } = require('./ayudas/simulaciones');

const TAMANOS = [[320, 568], [390, 844], [768, 1024], [900, 700], [959, 700], [960, 700], [1024, 768], [1366, 768]];
const ESPIA_DESPLAZAMIENTO = `
  window.__comportamientos = [];
  const desplazar = window.scrollTo.bind(window);
  window.scrollTo = (...args) => { if (typeof args[0] === 'object') window.__comportamientos.push(args[0].behavior); desplazar(...args); };
`;

let servidor;
let navegador;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await Navegador.abrir();
  await navegador.scriptInicial(SIMULACIONES_BASE + ESPIA_DESPLAZAMIENTO);
  await navegador.cliente.enviar('Emulation.setFocusEmulationEnabled', { enabled: true });
});

after(async () => {
  await navegador?.cerrar();
  servidor?.servidor.close();
});

const cuadros = () => navegador.evaluar(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => listo(true))))));

async function abrir(ancho = 1366, alto = 768) {
  await navegador.configurarVista({ ancho, alto, movil: ancho <= 520 });
  await navegador.ir(servidor.url);
  await navegador.evaluar(() => localStorage.setItem('mediVozGuia', '1'));
  await navegador.recargar();
  await navegador.esperarCondicion(() => Boolean(document.querySelector('.navegacion-flotante')), 'navegación lista');
  await cuadros();
}

async function alargar() {
  await navegador.evaluar(() => {
    const lista = document.getElementById('historyList');
    for (let i = 0; i < 30; i += 1) {
      const registro = document.createElement('div');
      registro.className = 'history-item';
      registro.textContent = 'Registro ficticio número ' + i + ' con texto de prueba suficientemente largo para ocupar la línea completa del historial.';
      lista.appendChild(registro);
    }
  });
  await cuadros();
}

async function irA(posicion) {
  await navegador.evaluar((y) => window.scrollTo(0, y), posicion);
  await cuadros();
}

const visibles = () => navegador.evaluar(() => ({
  subir: !document.querySelector('.navegacion-boton--subir').hidden,
  bajar: !document.querySelector('.navegacion-boton--bajar').hidden
}));

const esperarPosicion = (alFinal) => navegador.esperarCondicion(
  (fin) => Math.abs(window.scrollY - (fin ? document.documentElement.scrollHeight - window.innerHeight : 0)) < 2,
  'desplazamiento terminado', alFinal
);

describe('Botones de desplazamiento: utilidad y movimiento', () => {
  beforeEach(() => abrir());

  it('no aparecen si la página cabe y aparecen cuando el contenido crece', async () => {
    await abrir(1366, 2200);
    assert.deepEqual(await visibles(), { subir: false, bajar: false });
    await alargar();
    await alargar();
    await alargar();
    assert.deepEqual(await visibles(), { subir: false, bajar: true });
  });

  it('cada uno se oculta al llegar a su extremo', async () => {
    await alargar();
    assert.deepEqual(await visibles(), { subir: false, bajar: true });
    await irA(500);
    assert.deepEqual(await visibles(), { subir: true, bajar: true });
    await irA(1e6);
    assert.deepEqual(await visibles(), { subir: true, bajar: false });
  });

  it('desplazan con suavidad hasta el final y el inicio, sin mover la caja de transcripción', async () => {
    await navegador.evaluar(() => {
      const caja = document.getElementById('transcriptBox');
      caja.textContent = 'línea ficticia\n'.repeat(200);
      caja.style.whiteSpace = 'pre-wrap';
      caja.scrollTop = 60;
    });
    await alargar();
    await navegador.evaluar(() => document.querySelector('.navegacion-boton--bajar').click());
    await esperarPosicion(true);
    await cuadros();
    await navegador.evaluar(() => document.querySelector('.navegacion-boton--subir').click());
    await esperarPosicion(false);
    assert.deepEqual(await navegador.evaluar(() => window.__comportamientos), ['smooth', 'smooth']);
    assert.equal(await navegador.evaluar(() => document.getElementById('transcriptBox').scrollTop), 60);
  });

  it('respeta la preferencia de movimiento reducido', async () => {
    await navegador.cliente.enviar('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      await alargar();
      await navegador.evaluar(() => document.querySelector('.navegacion-boton--bajar').click());
      await esperarPosicion(true);
      assert.deepEqual(await navegador.evaluar(() => window.__comportamientos), ['auto']);
    } finally {
      await navegador.cliente.enviar('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  it('tienen etiqueta, se activan con el teclado y el foco pasa al botón que queda', async () => {
    await alargar();
    const m = await navegador.evaluar(() => ({
      region: document.querySelector('.navegacion-flotante').getAttribute('aria-label'),
      etiquetas: [...document.querySelectorAll('.navegacion-boton')].map((b) => b.getAttribute('aria-label')),
      tipos: [...document.querySelectorAll('.navegacion-boton')].map((b) => b.tagName + ':' + b.type)
    }));
    assert.deepEqual(m, { region: 'Desplazamiento de la página', etiquetas: ['Ir al inicio', 'Ir al final'], tipos: ['BUTTON:button', 'BUTTON:button'] });
    await navegador.evaluar(() => document.querySelector('.navegacion-boton--bajar').focus());
    for (const type of ['keyDown', 'keyUp']) {
      await navegador.cliente.enviar('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    }
    await esperarPosicion(true);
    await navegador.esperarCondicion(() => document.activeElement.classList.contains('navegacion-boton--subir'), 'foco en subir');
  });
});

describe('Botones de desplazamiento: sin tapar nada', () => {
  it('se ocultan con una ventana abierta, con la guía y al escribir en pantallas pequeñas', async () => {
    await abrir(390, 844);
    await alargar();
    await irA(1e6);
    assert.equal((await visibles()).subir, true);
    await navegador.evaluar(() => document.getElementById('abrirSeguridadBtn').click());
    await cuadros();
    assert.deepEqual(await visibles(), { subir: false, bajar: false }, 'con ventana');
    await navegador.evaluar(() => document.getElementById('cerrarSeguridadBtn').click());
    await navegador.evaluar(() => document.getElementById('ayudaBtn').click());
    await cuadros();
    assert.deepEqual(await visibles(), { subir: false, bajar: false }, 'con guía');
    await navegador.evaluar(() => document.querySelector('.guia-omitir').click());
    await irA(1e6);
    await navegador.evaluar(() => document.getElementById('patientInput').focus({ preventScroll: true }));
    await cuadros();
    assert.deepEqual(await visibles(), { subir: false, bajar: false }, 'escribiendo');
    await navegador.evaluar(() => document.activeElement.blur());
    await cuadros();
    assert.equal((await visibles()).subir, true);
  });

  for (const [ancho, alto] of TAMANOS) {
    it(`a ${ancho}x${alto} ningún botón visible queda sobre texto, controles, pie ni firma`, async () => {
      await abrir(ancho, alto);
      await alargar();
      const maximo = await navegador.evaluar(() => document.documentElement.scrollHeight - window.innerHeight);
      const posiciones = [...Array(Math.ceil(maximo / 90)).keys()].map((i) => i * 90).concat(maximo);
      for (const posicion of posiciones) {
        await irA(posicion);
        const choques = await navegador.evaluar(() => {
          const importante = 'button, input, select, textarea, a, [contenteditable="true"], .history-item, .aviso-cifrado, firma-medivoz, pie-profesional p, .pie__contacto span';
          return [...document.querySelectorAll('.navegacion-boton:not([hidden])')].flatMap((boton) => {
            const r = boton.getBoundingClientRect();
            const propios = [...document.querySelectorAll(importante)].filter((e) => e !== boton && !e.classList.contains('navegacion-boton'));
            return propios.filter((e) => {
              const o = e.getBoundingClientRect();
              return o.width && !(o.right <= r.left || o.left >= r.right || o.bottom <= r.top || o.top >= r.bottom);
            }).map((e) => boton.getAttribute('aria-label') + ' sobre ' + (e.id || e.className || e.tagName));
          });
        });
        assert.deepEqual(choques, [], `posición ${posicion}`);
      }
      await irA(maximo);
      await esperar(50);
      assert.equal((await visibles()).subir, true, 'al final de la página debe poder volver arriba');
    });
  }
});
