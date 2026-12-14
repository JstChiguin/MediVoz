const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lanzarOriginal = childProcess.spawn;
const lanzados = [];
let ejecutableAlternativo = null;

childProcess.spawn = function (ejecutable, argumentos, opciones) {
  const proceso = lanzarOriginal.call(this, ejecutableAlternativo || ejecutable, argumentos, opciones);
  const perfil = (argumentos || []).find((a) => String(a).startsWith('--user-data-dir='));
  if (perfil) lanzados.push({ proceso, perfil: perfil.slice(perfil.indexOf('=') + 1) });
  return proceso;
};

const { Navegador, esperar } = require('./ayudas/navegador');

const PRELOAD = path.join(__dirname, 'ayudas', 'fallo-arranque.js');
const LIMITE_ARCHIVO = 90000;

function vivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
}

function comprobarLiberado() {
  const { proceso, perfil } = lanzados.at(-1);
  if (proceso.pid) assert.equal(vivo(proceso.pid), false, 'el navegador sigue vivo');
  assert.equal(fs.existsSync(perfil), false, 'el perfil temporal sigue en disco');
}

function simularLectura(t, fallar) {
  const leerOriginal = fs.readFileSync;
  const lecturas = { total: 0 };
  t.mock.method(fs, 'readFileSync', (ruta, ...resto) => {
    if (String(ruta).endsWith('DevToolsActivePort')) {
      lecturas.total += 1;
      const codigo = fallar(lecturas.total);
      if (codigo) throw Object.assign(new Error(codigo + ': fallo de arranque simulado'), { code: codigo });
    }
    return leerOriginal.call(fs, ruta, ...resto);
  });
  return lecturas;
}

async function ejecutarConFallo(archivo, codigo) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'medivoz-arranque-'));
  const registro = path.join(carpeta, 'lanzados.jsonl');
  const entorno = { ...process.env, MEDIVOZ_REGISTRO_ARRANQUE: registro, MEDIVOZ_FALLO_ARRANQUE: codigo };
  delete entorno.NODE_TEST_CONTEXT;
  delete entorno.MEDIVOZ_URL;
  const proceso = lanzarOriginal(process.execPath, ['--require', PRELOAD, path.join(__dirname, archivo)], { env: entorno });
  let salida = '';
  let vencido = false;
  proceso.stdout.on('data', (trozo) => { salida += trozo; });
  proceso.stderr.on('data', (trozo) => { salida += trozo; });
  const reloj = setTimeout(() => {
    vencido = true;
    proceso.kill();
  }, LIMITE_ARCHIVO);
  const estado = await new Promise((resolver) => proceso.on('close', resolver));
  clearTimeout(reloj);
  const navegadores = fs.existsSync(registro) ? fs.readFileSync(registro, 'utf8').trim().split('\n').map((linea) => JSON.parse(linea)) : [];
  const huerfanos = navegadores.filter((n) => vivo(n.pid));
  const perfiles = navegadores.filter((n) => fs.existsSync(n.perfil));
  huerfanos.forEach((n) => { try { process.kill(n.pid); } catch (_) {} });
  fs.rmSync(carpeta, { recursive: true, force: true });
  return { estado, vencido, salida, navegadores, huerfanos, perfiles };
}

function comprobarFinLimpio(resultado, archivo, codigo) {
  assert.equal(resultado.vencido, false, archivo + ' no terminó por sí solo');
  assert.notEqual(resultado.estado, 0, archivo + ' debía terminar con error');
  assert.match(resultado.salida, new RegExp(codigo), archivo + ' ocultó el error de arranque');
  assert.ok(resultado.navegadores.length > 0, archivo + ' no llegó a lanzar el navegador');
  assert.deepEqual(resultado.huerfanos, [], archivo + ' dejó navegadores vivos');
  assert.deepEqual(resultado.perfiles, [], archivo + ' dejó perfiles temporales');
}

after(async () => {
  for (const { proceso, perfil } of lanzados) {
    try { proceso.kill(); } catch (_) {}
    await esperar(100);
    try { fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) {}
  }
});

describe('Arranque del navegador ante fallos', () => {
  it('reintenta mientras DevToolsActivePort está ocupado y termina arrancando', async (t) => {
    const lecturas = simularLectura(t, (intento) => (intento <= 3 ? 'EBUSY' : null));
    const navegador = await Navegador.abrir();
    try {
      assert.ok(lecturas.total >= 4, 'debía reintentar la lectura');
      assert.equal(await navegador.evaluar(() => 1 + 1), 2);
    } finally {
      await navegador.cerrar();
    }
  });

  it('si sigue ocupado al vencer el límite, falla con la causa y libera proceso y perfil', async (t) => {
    const lecturas = simularLectura(t, () => 'EBUSY');
    await assert.rejects(Navegador.abrir({ limiteArranque: 1500 }), (error) => {
      assert.equal(error.message, 'Tiempo agotado esperando: inicio del navegador (EBUSY)');
      assert.equal(error.cause?.code, 'EBUSY');
      return true;
    });
    assert.ok(lecturas.total > 1, 'debía reintentar la lectura');
    comprobarLiberado();
  });

  it('un error distinto de EBUSY no se oculta ni se reintenta, y libera proceso y perfil', async (t) => {
    const lecturas = simularLectura(t, () => 'EACCES');
    await assert.rejects(Navegador.abrir(), { code: 'EACCES' });
    assert.equal(lecturas.total, 1);
    comprobarLiberado();
  });

  it('si falla un paso posterior a la lectura del puerto, libera proceso y perfil', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('conexión simulada fallida'); });
    await assert.rejects(Navegador.abrir(), /conexión simulada fallida/);
    comprobarLiberado();
  });

  it('si el ejecutable no se puede lanzar, informa el error y borra el perfil', async (t) => {
    ejecutableAlternativo = path.join(os.tmpdir(), 'medivoz-navegador-inexistente');
    t.after(() => { ejecutableAlternativo = null; });
    await assert.rejects(Navegador.abrir(), { code: 'ENOENT' });
    comprobarLiberado();
  });
});

describe('Los archivos de pruebas terminan aunque el navegador no arranque', () => {
  it('con DevToolsActivePort siempre ocupado, aviso-cifrado termina solo y sin huérfanos', async () => {
    comprobarFinLimpio(await ejecutarConFallo('aviso-cifrado.test.js', 'EBUSY'), 'aviso-cifrado.test.js', 'EBUSY');
  });

  it('ningún archivo con navegador deja servidores ni navegadores abiertos', async (t) => {
    const archivos = fs.readdirSync(__dirname).filter((nombre) => nombre.endsWith('.test.js')
      && nombre !== path.basename(__filename)
      && fs.readFileSync(path.join(__dirname, nombre), 'utf8').includes('Navegador.abrir('));
    assert.ok(archivos.length >= 17, 'se esperaban al menos 17 archivos con navegador');
    for (const archivo of archivos) {
      await t.test(archivo, async () => {
        comprobarFinLimpio(await ejecutarConFallo(archivo, 'EACCES'), archivo, 'EACCES');
      });
    }
  });
});

describe('Arranques fallidos simultáneos', () => {
  it('varios arranques fallidos a la vez no dejan procesos ni perfiles', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('conexión simulada fallida'); });
    const previos = lanzados.length;
    const resultados = await Promise.allSettled(Array.from({ length: 6 }, () => Navegador.abrir()));
    assert.deepEqual(resultados.map((r) => r.status), Array(6).fill('rejected'));
    const nuevos = lanzados.slice(previos);
    assert.equal(nuevos.length, 6);
    assert.deepEqual(nuevos.filter((n) => vivo(n.proceso.pid)), []);
    assert.deepEqual(nuevos.filter((n) => fs.existsSync(n.perfil)), []);
  });
});
