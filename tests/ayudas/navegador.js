const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RUTAS_NAVEGADOR = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function esperarHasta(condicion, tiempoMaximo, descripcion) {
  const limite = Date.now() + tiempoMaximo;
  while (Date.now() < limite) {
    const resultado = await condicion();
    if (resultado) return resultado;
    await esperar(50);
  }
  throw new Error('Tiempo agotado esperando: ' + descripcion);
}

const LIMITE_COMANDO = 120000;
const LIMITE_CARGA = 20000;
const LIMITE_ARRANQUE = 20000;
const LIMITE_LIMPIEZA = 5000;

function conLimite(promesa, tiempoMaximo, descripcion) {
  let reloj;
  const limite = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('Tiempo agotado esperando: ' + descripcion)), tiempoMaximo);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj));
}

class ClienteCdp {
  constructor(socket, limiteComando = LIMITE_COMANDO) {
    this.socket = socket;
    this.limiteComando = limiteComando;
    this.cerrado = false;
    this.contador = 0;
    this.pendientes = new Map();
    this.escuchas = new Map();
    socket.addEventListener('message', (evento) => {
      const mensaje = JSON.parse(evento.data);
      if (mensaje.id && this.pendientes.has(mensaje.id)) {
        const { resolver, rechazar } = this.pendientes.get(mensaje.id);
        this.pendientes.delete(mensaje.id);
        if (mensaje.error) rechazar(new Error(mensaje.error.message));
        else resolver(mensaje.result);
        return;
      }
      (this.escuchas.get(mensaje.method) || []).forEach((escucha) => escucha(mensaje.params));
    });
    socket.addEventListener('close', () => {
      this.cerrado = true;
      this.pendientes.forEach(({ rechazar, metodo }) => rechazar(new Error('El navegador cerró la conexión durante ' + metodo)));
      this.pendientes.clear();
    });
  }

  enviar(metodo, parametros = {}) {
    if (this.cerrado) return Promise.reject(new Error('El navegador ya no está conectado: ' + metodo));
    const id = ++this.contador;
    const respuesta = new Promise((resolver, rechazar) => {
      this.pendientes.set(id, { resolver, rechazar, metodo });
      this.socket.send(JSON.stringify({ id, method: metodo, params: parametros }));
    });
    return conLimite(respuesta, this.limiteComando, 'respuesta del navegador a ' + metodo)
      .finally(() => this.pendientes.delete(id));
  }

  escuchar(metodo, escucha) {
    this.escuchas.set(metodo, [...(this.escuchas.get(metodo) || []), escucha]);
  }

  cuando(metodo) {
    return new Promise((resolver) => {
      const escucha = (parametros) => {
        this.escuchas.set(metodo, this.escuchas.get(metodo).filter((e) => e !== escucha));
        resolver(parametros);
      };
      this.escuchas.set(metodo, [...(this.escuchas.get(metodo) || []), escucha]);
    });
  }
}

async function esperarPuerto(archivoPuerto, tiempoMaximo, falloDeProceso) {
  let bloqueo;
  try {
    return await esperarHasta(() => {
      if (falloDeProceso()) throw falloDeProceso();
      try {
        return /^(\d+)\r?\n/.exec(fs.readFileSync(archivoPuerto, 'utf8'))?.[1];
      } catch (error) {
        if (error.code === 'EBUSY') bloqueo = error;
        else if (error.code !== 'ENOENT') throw error;
        return null;
      }
    }, tiempoMaximo, 'inicio del navegador');
  } catch (error) {
    if (bloqueo && !error.code) {
      error.cause = bloqueo;
      error.message += ' (' + bloqueo.code + ')';
    }
    throw error;
  }
}

async function borrarPerfil(perfil) {
  const limite = Date.now() + LIMITE_LIMPIEZA;
  let fallo;
  do {
    try {
      fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
      fallo = error;
    }
    await esperar(200);
    if (!fs.existsSync(perfil)) return;
  } while (Date.now() < limite);
  process.emitWarning('No se pudo borrar el perfil temporal del navegador ' + perfil + (fallo ? ': ' + fallo.message : ''));
}

async function liberarNavegador(proceso, perfil, socket) {
  try { socket?.close(); } catch (_) {}
  await esperar(300);
  if (proceso.pid && proceso.exitCode === null && proceso.signalCode === null) {
    const salida = new Promise((resolver) => proceso.once('exit', resolver));
    proceso.kill();
    await conLimite(salida, LIMITE_LIMPIEZA, 'cierre del navegador').catch((error) => process.emitWarning(error.message));
  }
  await borrarPerfil(perfil);
}

class Navegador {
  static async abrir(opciones = {}) {
    const ejecutable = RUTAS_NAVEGADOR.find((ruta) => fs.existsSync(ruta));
    if (!ejecutable) throw new Error('No se encontró Chrome ni Edge. Defina CHROME_PATH.');
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'medivoz-pruebas-'));
    const proceso = spawn(ejecutable, [
      '--headless=new',
      '--remote-debugging-port=0',
      '--user-data-dir=' + perfil,
      '--no-first-run',
      '--no-default-browser-check',
      ...(opciones.conGpu ? [] : ['--disable-gpu']),
      '--no-sandbox',
      ...(opciones.argumentos || []),
      'about:blank'
    ], { stdio: 'ignore' });
    let falloDeProceso;
    proceso.on('error', (error) => { falloDeProceso = error; });
    let socket;
    try {
      const puerto = await esperarPuerto(path.join(perfil, 'DevToolsActivePort'), opciones.limiteArranque ?? LIMITE_ARRANQUE, () => falloDeProceso);
      const paginas = await esperarHasta(async () => {
        const respuesta = await fetch(`http://127.0.0.1:${puerto}/json/list`);
        const lista = (await respuesta.json()).filter((p) => p.type === 'page');
        return lista.length ? lista : null;
      }, 20000, 'pestaña inicial');
      socket = new WebSocket(paginas[0].webSocketDebuggerUrl);
      await conLimite(new Promise((resolver, rechazar) => {
        socket.addEventListener('open', resolver);
        socket.addEventListener('error', rechazar);
      }), LIMITE_CARGA, 'conexión con el navegador');
      const cliente = new ClienteCdp(socket);
      await cliente.enviar('Page.enable');
      await cliente.enviar('Runtime.enable');
      await cliente.enviar('Network.enable');
      return new Navegador(proceso, perfil, cliente, socket);
    } catch (error) {
      await liberarNavegador(proceso, perfil, socket);
      throw error;
    }
  }

  constructor(proceso, perfil, cliente, socket) {
    this.proceso = proceso;
    this.perfil = perfil;
    this.cliente = cliente;
    this.socket = socket;
  }

  memoriaMb() {
    const { spawnSync } = require('child_process');
    const patron = path.basename(this.perfil);
    const orden = "$t=0; Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*" + patron + "*' } | ForEach-Object { $p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { $t += $p.WorkingSet64 } }; [math]::Round($t/1MB)";
    const resultado = spawnSync('powershell', ['-NoProfile', '-Command', orden], { encoding: 'utf8' });
    return Number(String(resultado.stdout).trim()) || 0;
  }

  async configurarVista({ ancho, alto, movil }) {
    await this.cliente.enviar('Emulation.setDeviceMetricsOverride', {
      width: ancho,
      height: alto,
      deviceScaleFactor: movil ? 2 : 1,
      mobile: Boolean(movil)
    });
  }

  registrarRed() {
    this.solicitudes = [];
    const porId = new Map();
    this.cliente.escuchar('Network.requestWillBeSent', (p) => {
      const registro = { url: p.request.url, metodo: p.request.method, cuerpo: p.request.postData || '', bloqueada: false };
      porId.set(p.requestId, registro);
      this.solicitudes.push(registro);
    });
    this.cliente.escuchar('Network.loadingFailed', (p) => {
      const registro = porId.get(p.requestId);
      if (registro && p.blockedReason) registro.bloqueada = true;
    });
    this.cliente.escuchar('Network.webSocketCreated', (p) => {
      this.solicitudes.push({ url: p.url, metodo: 'WEBSOCKET', cuerpo: '' });
    });
    return this.solicitudes;
  }

  async interceptarRespuesta(patron, transformar) {
    await this.cliente.enviar('Fetch.enable', { patterns: [{ urlPattern: patron, requestStage: 'Response' }] });
    this.cliente.escuchar('Fetch.requestPaused', async (p) => {
      try {
        const cuerpo = await this.cliente.enviar('Fetch.getResponseBody', { requestId: p.requestId });
        const original = cuerpo.base64Encoded ? Buffer.from(cuerpo.body, 'base64').toString('utf8') : cuerpo.body;
        const modificado = transformar(original);
        await this.cliente.enviar('Fetch.fulfillRequest', {
          requestId: p.requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: Buffer.from(modificado, 'utf8').toString('base64')
        });
      } catch (error) {
        await this.cliente.enviar('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
      }
    });
  }

  async bloquearUrls(patrones) {
    await this.cliente.enviar('Network.setBlockedURLs', { urls: patrones });
  }

  async scriptInicial(codigo) {
    await this.cliente.enviar('Page.addScriptToEvaluateOnNewDocument', { source: codigo });
  }

  async ir(url) {
    const cargada = this.cliente.cuando('Page.loadEventFired');
    await this.cliente.enviar('Page.navigate', { url });
    await conLimite(cargada, LIMITE_CARGA, 'carga de la página');
  }

  async recargar() {
    const cargada = this.cliente.cuando('Page.loadEventFired');
    await this.cliente.enviar('Page.reload');
    await conLimite(cargada, LIMITE_CARGA, 'recarga de la página');
  }

  async evaluar(funcion, ...argumentos) {
    const expresion = `(${funcion.toString()})(...${JSON.stringify(argumentos)})`;
    const resultado = await this.cliente.enviar('Runtime.evaluate', {
      expression: expresion,
      awaitPromise: true,
      returnByValue: true
    });
    if (resultado.exceptionDetails) {
      throw new Error(resultado.exceptionDetails.exception?.description || resultado.exceptionDetails.text);
    }
    return resultado.result.value;
  }

  async evaluarRespetandoCsp(expresion) {
    const resultado = await this.cliente.enviar('Runtime.evaluate', {
      expression: expresion,
      awaitPromise: true,
      returnByValue: true,
      allowUnsafeEvalBlockedByCSP: false
    });
    if (resultado.exceptionDetails) throw new Error(resultado.exceptionDetails.text);
    return resultado.result.value;
  }

  async esperarCondicion(funcion, descripcion, ...argumentos) {
    return esperarHasta(() => this.evaluar(funcion, ...argumentos), 8000, descripcion);
  }

  async esperarCondicionConLimite(limiteMs, funcion, descripcion, ...argumentos) {
    return esperarHasta(() => this.evaluar(funcion, ...argumentos), limiteMs, descripcion);
  }

  async cerrar() {
    try { await this.cliente.enviar('Browser.close'); } catch (_) {}
    await liberarNavegador(this.proceso, this.perfil, this.socket);
  }
}

module.exports = { Navegador, ClienteCdp, esperar };
