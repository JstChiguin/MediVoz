const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Navegador } = require('./ayudas/navegador');
const { iniciarServidor } = require('./servidor-estatico');
const { construir } = require('../herramientas/construir-distribucion');

const CORREO = 'contacto@chiguin.com';
const PORTAFOLIO = 'https://chiguin.com';
const MARCAS_DEL_PIE = [CORREO, '¿Necesitas una aplicación?', 'Ver portafolio', '©'];
const raiz = path.resolve(__dirname, '..');

let servidor;
let navegador;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await Navegador.abrir();
});

after(async () => {
  await navegador?.cerrar();
  servidor?.servidor.close();
});

async function abrir(ancho = 1366, alto = 768) {
  await navegador.configurarVista({ ancho, alto, movil: ancho <= 520 });
  await navegador.ir(servidor.url);
  await navegador.esperarCondicion(() => Boolean(document.querySelector('pie-profesional .pie')), 'pie renderizado');
}

function simularPortapapeles(falla) {
  window.__copiado = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (texto) => { window.__copiado.push(texto); return falla ? Promise.reject(new Error('denegado')) : Promise.resolve(); } }
  });
}

describe('Pie de página de identidad profesional', () => {
  beforeEach(() => abrir());

  it('hay un único pie, con el aviso de uso hospitalario conservado encima', async () => {
    const m = await navegador.evaluar(() => ({
      componentes: document.querySelectorAll('pie-profesional').length,
      pies: document.querySelectorAll('footer').length,
      aviso: document.querySelector('.aviso-uso').textContent,
      avisoEncima: document.querySelector('.aviso-uso').getBoundingClientRect().bottom <= document.querySelector('.pie').getBoundingClientRect().top,
      linea: getComputedStyle(document.querySelector('.pie')).borderTopWidth
    }));
    assert.deepEqual(m, { componentes: 1, pies: 1, aviso: 'MediVoz · Para uso interno hospitalario', avisoEncima: true, linea: '1px' });
  });

  it('muestra a la izquierda el año actual y el nombre, y a la derecha el contacto en orden', async () => {
    const m = await navegador.evaluar(() => {
      const autoria = document.querySelector('.pie__autoria').getBoundingClientRect();
      const contacto = document.querySelector('.pie__contacto').getBoundingClientRect();
      return {
        autoria: document.querySelector('.pie__autoria').textContent,
        anio: new Date().getFullYear(),
        partes: [...document.querySelector('.pie__contacto').children].map((e) => e.className),
        pregunta: document.querySelector('.pie__pregunta').textContent,
        izquierdaDerecha: autoria.right <= contacto.left
      };
    });
    assert.equal(m.autoria, `© ${m.anio} · MediVoz`);
    assert.equal(m.pregunta, '¿Necesitas una aplicación?');
    assert.deepEqual(m.partes, ['pie__pregunta', 'pie__grupo-correo', 'pie__separador', 'pie__portafolio']);
    assert.equal(m.izquierdaDerecha, true);
  });

  it('el correo es seleccionable y abre el cliente de correo con mailto', async () => {
    const m = await navegador.evaluar(() => {
      const a = document.querySelector('.pie__correo');
      const rango = document.createRange();
      rango.selectNodeContents(a);
      getSelection().removeAllRanges();
      getSelection().addRange(rango);
      return { texto: a.textContent, href: a.getAttribute('href'), seleccion: getSelection().toString(), modo: getComputedStyle(a).userSelect };
    });
    assert.equal(m.texto, CORREO);
    assert.equal(m.href, 'mailto:' + CORREO);
    assert.equal(m.seleccion, CORREO);
    assert.notEqual(m.modo, 'none');
  });

  it('el portafolio se abre en una pestaña nueva de forma segura', async () => {
    const m = await navegador.evaluar(() => {
      const a = document.querySelector('.pie__portafolio');
      return { texto: a.textContent, href: a.getAttribute('href'), destino: a.target, rel: a.rel };
    });
    assert.deepEqual(m, { texto: 'Ver portafolio ↗', href: PORTAFOLIO, destino: '_blank', rel: 'noopener noreferrer' });
  });

  it('copia el correo y lo confirma visualmente, y luego vuelve al estado inicial', async () => {
    await navegador.evaluar(simularPortapapeles, false);
    await navegador.evaluar(() => document.querySelector('.pie__copiar').click());
    await navegador.esperarCondicion(() => document.querySelector('.pie__estado').textContent === 'Correo copiado', 'confirmación');
    const m = await navegador.evaluar(() => ({
      copiado: window.__copiado,
      etiqueta: document.querySelector('.pie__copiar').getAttribute('aria-label'),
      rol: document.querySelector('.pie__estado').getAttribute('role'),
      visible: getComputedStyle(document.querySelector('.pie__estado')).display !== 'none',
      marcado: document.querySelector('.pie__copiar').classList.contains('pie__copiar--listo')
    }));
    assert.deepEqual(m, { copiado: [CORREO], etiqueta: 'Copiar correo', rol: 'status', visible: true, marcado: true });
    await navegador.esperarCondicion(() => document.querySelector('.pie__estado').textContent === '' && !document.querySelector('.pie__copiar--listo'), 'estado inicial');
  });

  it('si el portapapeles falla, lo dice y deja el correo seleccionado', async () => {
    await navegador.evaluar(simularPortapapeles, true);
    await navegador.evaluar(() => document.querySelector('.pie__copiar').click());
    await navegador.esperarCondicion(() => document.querySelector('.pie__estado').textContent.startsWith('No se pudo copiar'), 'aviso de fallo');
    assert.equal(await navegador.evaluar(() => getSelection().toString()), CORREO);
    assert.equal(await navegador.evaluar(() => Boolean(document.querySelector('.pie__copiar--listo'))), false);
  });
});

describe('Año automático', () => {
  it('toma el año del reloj del dispositivo', async () => {
    const { identifier } = await navegador.cliente.enviar('Page.addScriptToEvaluateOnNewDocument', {
      source: 'Date.prototype.getFullYear = () => 2041;'
    });
    try {
      await abrir();
      assert.equal(await navegador.evaluar(() => document.querySelector('.pie__autoria').textContent), '© 2041 · MediVoz');
    } finally {
      await navegador.cliente.enviar('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    }
  });
});

describe('Pie de página adaptable y sin interferencias', () => {
  const resoluciones = [[320, 568], [390, 844], [540, 720], [768, 1024], [844, 390], [1024, 768], [1100, 700], [1101, 700], [1366, 768], [1920, 1080]];
  for (const [ancho, alto] of resoluciones) {
    it(`a ${ancho}x${alto} cabe sin desborde, no tapa la aplicación y la firma no lo cubre`, async () => {
      await abrir(ancho, alto);
      const m = await navegador.evaluar(() => {
        document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
        const caja = (s) => document.querySelector(s).getBoundingClientRect();
        const cruza = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const firma = caja('firma-medivoz');
        const partes = ['.pie__autoria', '.pie__pregunta', '.pie__correo', '.pie__copiar', '.pie__portafolio'];
        return {
          desborde: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth,
          fuera: partes.filter((s) => caja(s).left < 0 || caja(s).right > window.innerWidth + 0.5 || caja(s).width === 0),
          cubiertas: partes.filter((s) => cruza(caja(s), firma)),
          posicion: getComputedStyle(document.querySelector('pie-profesional')).position,
          debajoDeLaTarjeta: caja('pie-profesional').top >= caja('.card').bottom,
          firmaAbajoIzquierda: firma.left <= 48 && window.innerHeight - firma.bottom <= 48,
          firmaFueraDelPie: !document.querySelector('pie-profesional').contains(document.querySelector('firma-medivoz'))
        };
      });
      assert.deepEqual(m, { desborde: false, fuera: [], cubiertas: [], posicion: 'static', debajoDeLaTarjeta: true, firmaAbajoIzquierda: true, firmaFueraDelPie: true });
    });
  }
});

describe('El pie no forma parte de lo que genera la aplicación', () => {
  beforeEach(async () => {
    await abrir();
    await navegador.evaluar(() => {
      localStorage.clear();
      localStorage.setItem('mediVozHistory', JSON.stringify([{ id: 1700000000001, doctor: 'Médico Ficticio', patient: 'Paciente Ficticio', text: 'Texto ficticio.', time: '01-01-26 10:00' }]));
    });
    await abrir();
  });

  it('no aparece en las ventanas de impresión', async () => {
    const hojas = await navegador.evaluar(() => {
      const escritos = [];
      window.open = () => ({ document: { write: (h) => escritos.push(h), close: () => {} } });
      document.querySelector('#historyList button[data-accion="imprimir"]').click();
      document.getElementById('printHistoryBtn').click();
      return escritos;
    });
    assert.equal(hojas.length, 2);
    for (const hoja of hojas) {
      for (const marca of MARCAS_DEL_PIE) assert.ok(!hoja.includes(marca), marca);
    }
  });

  it('no aparece en el Word ni en la copia JSON exportada', async () => {
    const textos = await navegador.evaluar(async () => {
      const blobs = [];
      const original = URL.createObjectURL;
      URL.createObjectURL = (b) => { blobs.push(b); return original.call(URL, b); };
      HTMLAnchorElement.prototype.click = () => {};
      window.confirm = () => true;
      const parrafos = [];
      const Parrafo = docx.TextRun;
      const vigilado = new Proxy(Parrafo, { construct: (C, args) => { parrafos.push(JSON.stringify(args)); return new C(...args); } });
      const Parr = docx.Paragraph;
      const vigiladoParrafo = new Proxy(Parr, { construct: (C, args) => { parrafos.push(JSON.stringify(args.map((a) => typeof a === 'string' ? a : ''))); return new C(...args); } });
      window.docx = { ...docx, TextRun: vigilado, Paragraph: vigiladoParrafo };
      document.querySelector('#historyList button[data-accion="word"]').click();
      document.getElementById('abrirSeguridadBtn').click();
      document.getElementById('exportarHistorialBtn').click();
      for (let i = 0; i < 100 && blobs.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
      const json = await blobs.find((b) => b.type.includes('json')).text();
      return { cantidad: blobs.length, contenido: parrafos.join('') + json };
    });
    assert.equal(textos.cantidad, 2);
    assert.match(textos.contenido, /Paciente Ficticio/);
    for (const marca of MARCAS_DEL_PIE) assert.ok(!textos.contenido.includes(marca), marca);
  });

  it('no aparece al imprimir la propia página a PDF', async () => {
    await navegador.cliente.enviar('Emulation.setEmulatedMedia', { media: 'print' });
    try {
      assert.equal(await navegador.evaluar(() => getComputedStyle(document.querySelector('pie-profesional')).display), 'none');
    } finally {
      await navegador.cliente.enviar('Emulation.setEmulatedMedia', { media: '' });
    }
  });
});

describe('Seguridad del pie y distribución', () => {
  it('no carga nada del portafolio ni agrega solicitudes externas al usarlo', async () => {
    const solicitudes = navegador.registrarRed();
    await abrir();
    await navegador.evaluar(simularPortapapeles, false);
    await navegador.evaluar(() => document.querySelector('.pie__copiar').click());
    const origen = new URL(servidor.url).origin;
    assert.ok(solicitudes.length > 0);
    assert.deepEqual(solicitudes.filter((s) => !s.url.startsWith(origen) && !/^(data|blob):/.test(s.url)), []);
  });

  it('el componente se publica en dist/', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'medivoz-pie-'));
    try {
      assert.ok(construir({ raiz, destino: path.join(carpeta, 'dist') }).archivos.includes('js/pie.js'));
    } finally {
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
  });
});
