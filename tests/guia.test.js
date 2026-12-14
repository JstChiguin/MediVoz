const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Navegador } = require('./ayudas/navegador');
const { iniciarServidor } = require('./servidor-estatico');
const { SIMULACIONES_BASE } = require('./ayudas/simulaciones');

const TAMANOS = [[320, 568], [390, 844], [768, 1024], [1366, 768]];
const TECLAS = { Tab: 9, Escape: 27 };
const ESPIA_MICROFONO = `
  window.__pedidosMicrofono = 0;
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { window.__pedidosMicrofono += 1; return Promise.reject(new Error('denegado')); };
`;

let servidor;
let navegador;
let solicitudes;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await Navegador.abrir();
  solicitudes = navegador.registrarRed();
  await navegador.scriptInicial(SIMULACIONES_BASE + ESPIA_MICROFONO);
});

after(async () => {
  await navegador?.cerrar();
  servidor?.servidor.close();
});

async function abrir(ancho = 1366, alto = 768, conservar = false) {
  await navegador.configurarVista({ ancho, alto, movil: ancho <= 520 });
  await navegador.ir(servidor.url);
  if (!conservar) {
    await navegador.evaluar(() => localStorage.clear());
    await navegador.recargar();
  }
  await navegador.esperarCondicion(() => Boolean(document.getElementById('ayudaBtn') && document.querySelector('.guia-ficha')), 'guía lista');
}

const pulsar = (selector) => navegador.evaluar((s) => document.querySelector(s).click(), selector);

async function tecla(nombre, mayusculas = false) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await navegador.cliente.enviar('Input.dispatchKeyEvent', {
      type, key: nombre, code: nombre, windowsVirtualKeyCode: TECLAS[nombre], modifiers: mayusculas ? 8 : 0
    });
  }
}

const estado = () => navegador.evaluar(() => ({
  abierta: !document.querySelector('.guia-ficha').hidden,
  invitacion: Boolean(document.querySelector('.guia-invitacion')),
  progreso: document.querySelector('.guia-progreso').textContent,
  titulo: document.querySelector('.guia-titulo').textContent,
  atrasDesactivado: document.querySelector('.guia-atras').disabled,
  siguienteOculto: document.querySelector('.guia-siguiente').hidden,
  finalizarOculto: document.querySelector('.guia-finalizar').hidden,
  preferencia: localStorage.getItem('mediVozGuia'),
  claves: Object.keys(localStorage).sort(),
  foco: document.activeElement.id || document.activeElement.className
}));

describe('Guía interactiva: invitación y recuerdo', () => {
  beforeEach(() => abrir());

  it('en la primera visita invita sin abrirse sola ni guardar nada', async () => {
    const m = await estado();
    assert.equal(m.invitacion, true);
    assert.equal(m.abierta, false);
    assert.equal(m.preferencia, null);
  });

  it('la primera visita muestra la bienvenida sin desplazar y no vuelve tras completar u omitir la guía', async () => {
    for (const [ancho, alto] of [[1366, 768], [390, 844]]) {
      for (const salida of ['.guia-finalizar', '.guia-omitir']) {
        await abrir(ancho, alto);
        const bienvenida = await navegador.evaluar(() => {
          const aviso = document.querySelector('.guia-invitacion');
          const caja = aviso.getBoundingClientRect();
          return {
            visible: caja.height > 0 && caja.top >= 0 && caja.bottom <= window.innerHeight,
            botones: [...aviso.querySelectorAll('button')].map((b) => b.textContent),
            pasosAbiertos: !document.querySelector('.guia-ficha').hidden
          };
        });
        assert.deepEqual(bienvenida, { visible: true, botones: ['Comenzar guía', 'Ahora no'], pasosAbiertos: false }, `${ancho}x${alto}`);
        await pulsar('.guia-ver');
        assert.equal((await estado()).abierta, true);
        await pulsar(salida);
        await abrir(ancho, alto, true);
        assert.equal((await estado()).invitacion, false, `${salida} a ${ancho}x${alto}`);
      }
    }
  });

  it('«Ahora no» oculta la invitación para siempre y la guía sigue disponible en Ayuda', async () => {
    await pulsar('.guia-ahora-no');
    assert.equal((await estado()).preferencia, '1');
    await abrir(1366, 768, true);
    assert.equal((await estado()).invitacion, false);
    await pulsar('#ayudaBtn');
    assert.equal((await estado()).abierta, true);
  });

  it('recorre los siete pasos hacia adelante y atrás y al finalizar guarda solo la preferencia', async () => {
    const antes = (await estado()).claves;
    await pulsar('.guia-ver');
    let m = await estado();
    assert.equal(m.progreso, 'Paso 1 de 7');
    assert.equal(m.atrasDesactivado, true);
    assert.equal(m.finalizarOculto, true);
    await pulsar('.guia-siguiente');
    await pulsar('.guia-atras');
    assert.equal((await estado()).progreso, 'Paso 1 de 7');
    const titulos = [(await estado()).titulo];
    for (let paso = 2; paso <= 7; paso += 1) {
      await pulsar('.guia-siguiente');
      m = await estado();
      assert.equal(m.progreso, `Paso ${paso} de 7`);
      titulos.push(m.titulo);
    }
    assert.deepEqual(titulos, ['Profesional y paciente', 'Motor de voz y privacidad', 'Dictado', 'Edición y revisión', 'Guardar y copiar', 'Historial cifrado', 'Exportación']);
    assert.equal(m.siguienteOculto, true);
    assert.equal(m.finalizarOculto, false);
    await pulsar('.guia-finalizar');
    m = await estado();
    assert.equal(m.abierta, false);
    assert.equal(m.invitacion, false);
    assert.deepEqual(m.claves, [...antes, 'mediVozGuia'].sort());
    assert.equal(m.preferencia, '1');
  });

  it('«Omitir» y Escape cierran, recuerdan la preferencia y devuelven el foco a Ayuda', async () => {
    await pulsar('#ayudaBtn');
    await pulsar('.guia-omitir');
    let m = await estado();
    assert.equal(m.abierta, false);
    assert.equal(m.preferencia, '1');
    assert.equal(m.foco, 'ayudaBtn');
    await pulsar('#ayudaBtn');
    await tecla('Escape');
    m = await estado();
    assert.equal(m.abierta, false);
    assert.equal(m.foco, 'ayudaBtn');
  });
});

describe('Guía interactiva: accesibilidad y privacidad', () => {
  beforeEach(() => abrir());

  it('es un diálogo rotulado, anuncia los cambios y el tabulador no sale de él', async () => {
    await pulsar('#ayudaBtn');
    const m = await navegador.evaluar(() => {
      const ficha = document.querySelector('.guia-ficha');
      return {
        rol: ficha.getAttribute('role'),
        modal: ficha.getAttribute('aria-modal'),
        titulo: document.getElementById(ficha.getAttribute('aria-labelledby')).textContent,
        vivo: ficha.querySelector('.guia-contenido').getAttribute('aria-live'),
        inertes: ['header', '.card', 'pie-profesional'].map((s) => document.querySelector(s).inert)
      };
    });
    assert.deepEqual(m, { rol: 'dialog', modal: 'true', titulo: 'Profesional y paciente', vivo: 'polite', inertes: [true, true, true] });
    for (let i = 0; i < 6; i += 1) {
      await tecla('Tab', i > 3);
      assert.equal(await navegador.evaluar(() => document.querySelector('.guia-ficha').contains(document.activeElement)), true);
    }
    await pulsar('.guia-omitir');
    assert.equal(await navegador.evaluar(() => document.querySelector('.card').inert), false);
  });

  it('recorrerla no pide el micrófono, no graba, no descarga el modelo ni toca los campos', async () => {
    solicitudes.length = 0;
    const foto = () => navegador.evaluar(() => ({
      microfono: window.__pedidosMicrofono,
      reconocimientos: window.__reconocimientos.length,
      grabando: document.getElementById('micBtn').classList.contains('recording'),
      paciente: document.getElementById('patientInput').value,
      texto: document.getElementById('transcriptBox').textContent.trim(),
      violaciones: window.__violacionesCsp.length
    }));
    const antes = await foto();
    await pulsar('#ayudaBtn');
    for (let paso = 1; paso < 7; paso += 1) await pulsar('.guia-siguiente');
    await pulsar('.guia-finalizar');
    assert.deepEqual(await foto(), antes);
    assert.equal(antes.microfono, 0);
    assert.deepEqual(solicitudes.filter((s) => /\/modelos\/|\/js\/ia\/|vendor\/ort/.test(s.url) || !s.url.startsWith(servidor.url)), []);
  });

  it('explica la diferencia de privacidad entre motores y que el cifrado es opcional', async () => {
    await pulsar('#ayudaBtn');
    await pulsar('.guia-siguiente');
    const motores = await navegador.evaluar(() => document.querySelector('.guia-texto').textContent);
    assert.match(motores, /IA local.*no sale de él.*Chrome.*servicios externos/);
    for (let paso = 2; paso < 6; paso += 1) await pulsar('.guia-siguiente');
    const cifrado = await navegador.evaluar(() => document.querySelector('.guia-texto').textContent);
    assert.match(cifrado, /opcional.*Si la pierdes, no podrás recuperar/);
  });

  it('Ayuda se desactiva mientras se dicta', async () => {
    await navegador.evaluar(() => document.getElementById('micBtn').classList.add('recording'));
    await navegador.esperarCondicion(() => document.getElementById('ayudaBtn').disabled && document.querySelector('.guia-ver').disabled, 'Ayuda desactivada');
    await navegador.evaluar(() => document.getElementById('micBtn').classList.remove('recording'));
    await navegador.esperarCondicion(() => !document.getElementById('ayudaBtn').disabled, 'Ayuda activada');
  });
});

describe('Guía interactiva: tamaños de pantalla y firma', () => {
  for (const [ancho, alto] of TAMANOS) {
    it(`a ${ancho}x${alto} cada paso muestra la zona y la ficha sin tapar la firma`, async () => {
      await abrir(ancho, alto);
      const firma = () => navegador.evaluar(() => {
        const e = document.querySelector('firma-medivoz');
        const r = e.getBoundingClientRect();
        return { texto: e.innerText.replace(/\s+/g, ' ').trim(), izquierda: Math.round(r.left), abajo: Math.round(window.innerHeight - r.bottom) };
      });
      const antes = await firma();
      assert.equal(antes.texto, 'by Chiguin v2.4.0');
      assert.ok(antes.izquierda <= 24 && antes.abajo <= 24);
      await pulsar('#ayudaBtn');
      for (let paso = 1; paso <= 7; paso += 1) {
        const m = await navegador.evaluar(() => {
          const caja = (e) => e.getBoundingClientRect();
          const ficha = caja(document.querySelector('.guia-ficha'));
          const sello = caja(document.querySelector('firma-medivoz'));
          const zona = caja(document.querySelector('.guia-resaltado'));
          const boton = caja(document.querySelector('.guia-acciones .btn-sm.primary:not([hidden])'));
          return {
            fichaDentro: ficha.left >= 0 && ficha.right <= window.innerWidth && ficha.top >= 0 && ficha.bottom <= window.innerHeight,
            botonDentro: boton.top >= ficha.top && boton.bottom <= ficha.bottom + 1,
            sobreLaFirma: !(ficha.bottom <= sello.top || ficha.top >= sello.bottom || ficha.right <= sello.left || ficha.left >= sello.right),
            zonaVisible: zona.top >= 0 && zona.top < ficha.top,
            contornos: [...document.querySelectorAll('.guia-resaltado')].every((e) => getComputedStyle(e).outlineStyle === 'solid')
          };
        });
        assert.deepEqual(m, { fichaDentro: true, botonDentro: true, sobreLaFirma: false, zonaVisible: true, contornos: true }, `paso ${paso}`);
        assert.deepEqual(await firma(), antes, `firma en el paso ${paso}`);
        if (paso < 7) await pulsar('.guia-siguiente');
      }
    });
  }
});
