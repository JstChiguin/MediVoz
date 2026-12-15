const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MIB = 1024 * 1024;
const LIMITE_BYTES_POR_ARCHIVO = 25 * MIB;
const LIMITE_ARCHIVOS = 20000;
const CARPETA_MODELO = 'modelos/conformer-es';

const ARCHIVOS_PUBLICOS = ['index.html', '404.html', 'favicon.ico', 'manifest.webmanifest', '_headers'];
const CARPETAS_PUBLICAS = ['css', 'js', 'iconos', 'modelos'];

const EXTENSIONES_PERMITIDAS = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.woff2', '.png', '.ico',
  '.webmanifest', '.wasm', '.onnx', '.txt', '.md'
]);
const PATRON_FRAGMENTO = /\.onnx\.parte\d+$/;
const MARKDOWN_PERMITIDO = new Set(['modelos/conformer-es/ATRIBUCION.md']);

function calcularHuella(datos) {
  return crypto.createHash('sha256').update(datos).digest('hex');
}

function listarArchivos(carpeta, base = carpeta) {
  return fs.readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = path.join(carpeta, entrada.name);
    return entrada.isDirectory() ? listarArchivos(ruta, base) : [path.relative(base, ruta).split(path.sep).join('/')];
  });
}

function esArchivoPermitido(ruta) {
  if (PATRON_FRAGMENTO.test(ruta)) return true;
  const extension = path.extname(ruta);
  if (extension === '.md') return MARKDOWN_PERMITIDO.has(ruta);
  return EXTENSIONES_PERMITIDAS.has(extension) || ruta === '_headers';
}

function reunirArchivosPublicos(raiz) {
  const archivos = [...ARCHIVOS_PUBLICOS];
  for (const carpeta of CARPETAS_PUBLICAS) {
    for (const archivo of listarArchivos(path.join(raiz, carpeta), raiz)) archivos.push(archivo);
  }
  for (const archivo of archivos) {
    if (!fs.existsSync(path.join(raiz, archivo))) throw new Error('Falta el archivo público obligatorio: ' + archivo);
    if (!esArchivoPermitido(archivo)) throw new Error('Archivo no permitido en la distribución: ' + archivo);
  }
  return archivos.sort();
}

function verificarLimites(destino, archivos) {
  if (archivos.length > LIMITE_ARCHIVOS) {
    throw new Error('La distribución tiene ' + archivos.length + ' archivos y el límite gratuito es ' + LIMITE_ARCHIVOS);
  }
  for (const archivo of archivos) {
    const tamano = fs.statSync(path.join(destino, archivo)).size;
    if (tamano > LIMITE_BYTES_POR_ARCHIVO) {
      throw new Error(archivo + ' pesa ' + tamano + ' bytes y supera el límite de 25 MiB por archivo');
    }
  }
}

function verificarModelo(destino) {
  const carpeta = path.join(destino, CARPETA_MODELO);
  const manifiesto = JSON.parse(fs.readFileSync(path.join(carpeta, 'manifiesto.json'), 'utf8'));
  for (const archivo of manifiesto.archivos) {
    if (archivo.huellas_partes.length !== archivo.partes.length) {
      throw new Error('El manifiesto de ' + archivo.nombre + ' no declara una huella por fragmento');
    }
    const trozos = archivo.partes.map((parte, indice) => {
      const datos = fs.readFileSync(path.join(carpeta, parte));
      if (calcularHuella(datos) !== archivo.huellas_partes[indice]) {
        throw new Error('La huella SHA-256 del fragmento ' + parte + ' no coincide con el manifiesto');
      }
      return datos;
    });
    const unido = Buffer.concat(trozos);
    if (unido.length !== archivo.tamano || calcularHuella(unido) !== archivo.sha256) {
      throw new Error('El archivo ' + archivo.nombre + ' reconstruido no coincide con el manifiesto');
    }
  }
  return manifiesto.archivos.length;
}

function verificarCabeceras(raiz, destino) {
  const publicado = path.join(destino, '_headers');
  if (!fs.existsSync(publicado)) throw new Error('El archivo _headers no está en la distribución');
  if (!fs.readFileSync(publicado).equals(fs.readFileSync(path.join(raiz, '_headers')))) {
    throw new Error('El archivo _headers de la distribución difiere del original');
  }
}

function construir({ raiz, destino }) {
  const archivos = reunirArchivosPublicos(raiz);
  fs.rmSync(destino, { recursive: true, force: true });
  for (const archivo of archivos) {
    const salida = path.join(destino, archivo);
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    fs.copyFileSync(path.join(raiz, archivo), salida);
  }
  verificarLimites(destino, archivos);
  const modelos = verificarModelo(destino);
  verificarCabeceras(raiz, destino);
  const bytes = archivos.reduce((suma, archivo) => suma + fs.statSync(path.join(destino, archivo)).size, 0);
  return { archivos, bytes, modelos };
}

if (require.main === module) {
  const raiz = path.resolve(__dirname, '..');
  const destino = path.resolve(raiz, process.argv[2] || 'dist');
  try {
    const { archivos, bytes, modelos } = construir({ raiz, destino });
    console.log('Distribución lista en ' + path.relative(raiz, destino) + ': ' + archivos.length + ' archivos, ' + (bytes / MIB).toFixed(1) + ' MiB');
    console.log('Modelo verificado con SHA-256: ' + modelos + ' archivos reconstruidos y todos los fragmentos coinciden');
    console.log('_headers incluido e idéntico al original');
  } catch (error) {
    console.error('Error al construir la distribución: ' + error.message);
    process.exit(1);
  }
}

module.exports = { construir, reunirArchivosPublicos, esArchivoPermitido, calcularHuella, LIMITE_BYTES_POR_ARCHIVO, LIMITE_ARCHIVOS };
