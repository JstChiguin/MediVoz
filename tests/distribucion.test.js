const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { construir, esArchivoPermitido, calcularHuella, LIMITE_BYTES_POR_ARCHIVO } = require('../herramientas/construir-distribucion');
const { leerCabeceras, cabecerasPara } = require('./servidor-estatico');

const raiz = path.resolve(__dirname, '..');
const carpetasTemporales = [];

function carpetaTemporal() {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'medivoz-dist-'));
  carpetasTemporales.push(carpeta);
  return carpeta;
}

function escribir(base, ruta, contenido) {
  const destino = path.join(base, ruta);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, contenido);
}

function crearProyectoMinimo() {
  const base = carpetaTemporal();
  const parteA = Buffer.from('primera-parte');
  const parteB = Buffer.from('segunda-parte');
  const completo = Buffer.concat([parteA, parteB]);
  escribir(base, 'index.html', '<!doctype html>');
  escribir(base, '404.html', '<!doctype html>');
  escribir(base, 'favicon.ico', 'ico');
  escribir(base, 'manifest.webmanifest', '{}');
  escribir(base, '_headers', '/*\n  X-Frame-Options: DENY\n');
  escribir(base, 'css/styles.css', 'body{}');
  escribir(base, 'js/script.js', 'void 0;');
  escribir(base, 'iconos/icono.png', 'png');
  escribir(base, 'modelos/conformer-es/m.onnx.parte0', parteA);
  escribir(base, 'modelos/conformer-es/m.onnx.parte1', parteB);
  escribir(base, 'modelos/conformer-es/manifiesto.json', JSON.stringify({
    archivos: [{
      nombre: 'm.onnx',
      tamano: completo.length,
      sha256: calcularHuella(completo),
      partes: ['m.onnx.parte0', 'm.onnx.parte1'],
      huellas_partes: [calcularHuella(parteA), calcularHuella(parteB)]
    }]
  }));
  return base;
}

after(() => {
  for (const carpeta of carpetasTemporales) fs.rmSync(carpeta, { recursive: true, force: true });
});

describe('Construcción de la distribución para Cloudflare Pages', () => {
  const destinoReal = path.join(carpetaTemporal(), 'dist');
  const resultado = construir({ raiz, destino: destinoReal });
  const publicados = new Set(resultado.archivos);

  it('incluye todo lo necesario para ejecutar la aplicación', () => {
    for (const ruta of [
      'index.html', 'favicon.ico', 'manifest.webmanifest', '_headers', 'css/styles.css', 'css/fuentes.css',
      '404.html', 'js/config.js', 'js/firma.js', 'js/script.js', 'js/ia/trabajador.js', 'js/vendor/ort/ort.wasm.min.mjs',
      'js/vendor/ort/ort-wasm-simd-threaded.wasm', 'js/vendor/ort/ort-wasm-simd-threaded.mjs',
      'modelos/conformer-es/manifiesto.json', 'modelos/conformer-es/encoder.int8.onnx.parte0',
      'modelos/conformer-es/decoder.int8.onnx'
    ]) {
      assert.ok(publicados.has(ruta), ruta);
      assert.ok(fs.existsSync(path.join(destinoReal, ruta)), ruta);
    }
    assert.ok(resultado.archivos.some((r) => r.endsWith('.woff2')));
  });

  it('no publica pruebas, evaluaciones, herramientas, metadatos de Git ni documentos internos', () => {
    const prohibidos = [/^tests\//, /^evaluacion\//, /^herramientas\//, /^\.git/, /^\.github\//, /^node_modules\//, /^package\.json$/, /^README\.md$/, /^V1$/];
    for (const ruta of publicados) {
      for (const patron of prohibidos) assert.doesNotMatch(ruta, patron, ruta);
    }
    assert.deepEqual(fs.readdirSync(destinoReal).sort(), ['404.html', '_headers', 'css', 'favicon.ico', 'iconos', 'index.html', 'js', 'manifest.webmanifest', 'modelos']);
  });

  it('solo contiene archivos versionados en Git', () => {
    const rastreados = new Set(execFileSync('git', ['ls-files'], { cwd: raiz, encoding: 'utf8' }).split('\n').filter(Boolean));
    for (const ruta of publicados) assert.ok(rastreados.has(ruta), ruta + ' no está versionado');
  });

  it('respeta los límites gratuitos: 25 MiB por archivo y 20.000 archivos', () => {
    assert.ok(publicados.size <= 20000);
    for (const ruta of publicados) {
      assert.ok(fs.statSync(path.join(destinoReal, ruta)).size <= LIMITE_BYTES_POR_ARCHIVO, ruta);
    }
  });

  it('conserva los fragmentos del modelo con sus huellas SHA-256', () => {
    const manifiesto = JSON.parse(fs.readFileSync(path.join(destinoReal, 'modelos/conformer-es/manifiesto.json'), 'utf8'));
    for (const archivo of manifiesto.archivos) {
      archivo.partes.forEach((parte, indice) => {
        const datos = fs.readFileSync(path.join(destinoReal, 'modelos/conformer-es', parte));
        assert.equal(calcularHuella(datos), archivo.huellas_partes[indice], parte);
      });
    }
  });

  it('incorpora _headers idéntico al original, con las cabeceras de seguridad', () => {
    const publicado = fs.readFileSync(path.join(destinoReal, '_headers'));
    assert.ok(publicado.equals(fs.readFileSync(path.join(raiz, '_headers'))));
    const cabeceras = cabecerasPara(leerCabeceras(publicado.toString('utf8')), '/index.html');
    assert.equal(cabeceras['X-Frame-Options'], 'DENY');
    assert.match(cabeceras['Content-Security-Policy'], /frame-ancestors 'none'/);
    assert.equal(cabeceras['X-Content-Type-Options'], 'nosniff');
  });

  it('conserva la versión y la firma centralizadas sin cambios', () => {
    const origen = fs.readFileSync(path.join(raiz, 'js/config.js'));
    assert.ok(origen.equals(fs.readFileSync(path.join(destinoReal, 'js/config.js'))));
  });

  it('es repetible: reconstruir deja exactamente el mismo contenido', () => {
    const otro = path.join(carpetaTemporal(), 'dist');
    const segundo = construir({ raiz, destino: otro });
    assert.deepEqual(segundo.archivos, resultado.archivos);
    assert.equal(segundo.bytes, resultado.bytes);
  });
});

describe('La construcción se detiene ante errores', () => {
  it('construye un proyecto mínimo válido', () => {
    const base = crearProyectoMinimo();
    const { archivos } = construir({ raiz: base, destino: path.join(base, 'dist') });
    assert.ok(archivos.includes('_headers'));
  });

  it('rechaza un fragmento del modelo alterado', () => {
    const base = crearProyectoMinimo();
    escribir(base, 'modelos/conformer-es/m.onnx.parte1', 'alterada-parte');
    assert.throws(() => construir({ raiz: base, destino: path.join(base, 'dist') }), /huella SHA-256/);
  });

  it('rechaza un proyecto sin _headers', () => {
    const base = crearProyectoMinimo();
    fs.rmSync(path.join(base, '_headers'));
    assert.throws(() => construir({ raiz: base, destino: path.join(base, 'dist') }), /_headers/);
  });

  it('rechaza archivos con extensión no permitida', () => {
    const base = crearProyectoMinimo();
    escribir(base, 'js/secreto.pem', 'clave');
    assert.throws(() => construir({ raiz: base, destino: path.join(base, 'dist') }), /no permitido/);
  });

  it('rechaza un archivo que supera 25 MiB', () => {
    const base = crearProyectoMinimo();
    escribir(base, 'js/enorme.js', Buffer.alloc(LIMITE_BYTES_POR_ARCHIVO + 1));
    assert.throws(() => construir({ raiz: base, destino: path.join(base, 'dist') }), /25 MiB/);
  });

  it('solo admite el markdown de atribución del modelo', () => {
    assert.equal(esArchivoPermitido('modelos/conformer-es/ATRIBUCION.md'), true);
    assert.equal(esArchivoPermitido('README.md'), false);
    assert.equal(esArchivoPermitido('modelos/conformer-es/encoder.int8.onnx.parte3'), true);
  });
});
