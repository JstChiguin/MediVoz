const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Navegador } = require('./ayudas/navegador');
const { iniciarServidor } = require('./servidor-estatico');

const raiz = path.resolve(__dirname, '..');
const leer = (archivo) => fs.readFileSync(path.join(raiz, archivo), 'utf8');
const politica = (html) => html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];

const INEXISTENTES = ['no-existe', 'a/b/c', 'js/no-existe.js', 'modelos/conformer-es/no-existe.parte0'];
const EXISTENTES = ['', 'js/config.js', 'js/firma.js', 'js/ia/trabajador.js', 'js/vendor/ort/ort.wasm.min.mjs',
  'js/vendor/ort/ort-wasm-simd-threaded.wasm', 'modelos/conformer-es/manifiesto.json',
  'modelos/conformer-es/encoder.int8.onnx.parte0', 'manifest.webmanifest', 'favicon.ico', 'css/styles.css'];

let servidor;
let navegador;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await Navegador.abrir();
  await navegador.scriptInicial("window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));");
});

after(async () => {
  await navegador?.cerrar();
  servidor?.servidor.close();
});

describe('Página de dirección inexistente', () => {
  it('las rutas inexistentes responden 404 con la página propia y las cabeceras de seguridad', async () => {
    for (const ruta of INEXISTENTES) {
      const respuesta = await fetch(servidor.url + ruta);
      assert.equal(respuesta.status, 404, ruta);
      assert.match(respuesta.headers.get('content-type'), /text\/html/, ruta);
      assert.match(respuesta.headers.get('content-security-policy'), /default-src 'none'/, ruta);
      assert.equal(respuesta.headers.get('x-frame-options'), 'DENY', ruta);
      assert.match(await respuesta.text(), /Página no encontrada/, ruta);
    }
  });

  it('las rutas existentes siguen respondiendo 200 con su propio contenido', async () => {
    for (const ruta of EXISTENTES) {
      const respuesta = await fetch(servidor.url + ruta);
      assert.equal(respuesta.status, 200, ruta);
      assert.doesNotMatch((await respuesta.text()).slice(0, 2000), /Página no encontrada/, ruta);
    }
  });

  it('usa la misma política de seguridad que la aplicación, sin recursos externos ni código en línea', () => {
    const html = leer('404.html');
    assert.equal(politica(html), politica(leer('index.html')));
    assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=|<script(?![^>]*\ssrc=)|(src|href)="https?:/);
  });

  for (const [ancho, alto] of [[320, 568], [390, 844], [844, 390], [1366, 768]]) {
    it(`a ${ancho}x${alto} en una ruta profunda muestra la firma, la versión y el pie, sin desbordes ni peticiones externas`, async () => {
      await navegador.configurarVista({ ancho, alto, movil: ancho <= 520 });
      const solicitudes = navegador.solicitudes || navegador.registrarRed();
      solicitudes.length = 0;
      await navegador.ir(servidor.url + 'ruta/que/no-existe');
      const estado = await navegador.evaluar(() => {
        const firma = document.querySelector('firma-medivoz').getBoundingClientRect();
        const enlace = document.querySelector('.no-encontrada a').getBoundingClientRect();
        return {
          autor: document.querySelector('.firma-medivoz__autor').innerText,
          version: document.querySelector('.firma-medivoz__version').innerText,
          izquierda: firma.left <= 48 && window.innerHeight - firma.bottom <= 48 && firma.right < window.innerWidth / 2,
          libre: enlace.right <= firma.left || enlace.left >= firma.right || enlace.bottom <= firma.top || enlace.top >= firma.bottom,
          pie: Boolean(document.querySelector('pie-profesional .pie')),
          desborde: document.documentElement.scrollWidth > window.innerWidth,
          fondo: getComputedStyle(document.body).backgroundColor,
          csp: window.__csp
        };
      });
      assert.deepEqual(estado, { autor: 'by Chiguin', version: 'v2.4.0', izquierda: true, libre: true, pie: true, desborde: false, fondo: 'rgb(15, 35, 64)', csp: [] });
      assert.deepEqual(solicitudes.filter((s) => !s.url.startsWith(servidor.url) && !s.url.startsWith('data:')), []);
    });
  }

  it('el enlace vuelve a la aplicación y esta carga completa', async () => {
    await navegador.ir(servidor.url + 'no-existe');
    await navegador.evaluar(() => document.querySelector('.no-encontrada a').click());
    await navegador.esperarCondicion(() => location.pathname === '/' && Boolean(document.getElementById('micBtn')) && document.querySelector('.firma-medivoz__version')?.innerText === 'v2.4.0', 'aplicación cargada');
  });
});
