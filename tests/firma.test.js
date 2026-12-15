const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Navegador } = require('./ayudas/navegador');
const { iniciarServidor } = require('./servidor-estatico');

const VERSION_ESPERADA = '2.4.0';
const TEXTO_FIRMA = 'by Chiguin';
const MARGEN_ESQUINA = 48;
const ALTURA_MAXIMA_RESERVA = 80;

const vistas = [
  { nombre: 'escritorio', ancho: 1366, alto: 768, movil: false },
  { nombre: 'móvil', ancho: 390, alto: 844, movil: true }
];

let servidor;
let navegador;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await Navegador.abrir();
  await navegador.bloquearUrls(['*fonts.googleapis.com*', '*fonts.gstatic.com*', '*unpkg.com*']);
});

after(async () => {
  await navegador?.cerrar();
  servidor?.servidor.close();
});

function medirFirma() {
  const firma = document.querySelector('firma-medivoz');
  const autor = firma && firma.querySelector('.firma-medivoz__autor');
  const version = firma && firma.querySelector('.firma-medivoz__version');
  const caja = (el) => {
    const r = el.getBoundingClientRect();
    return { izquierda: r.left, derecha: r.right, arriba: r.top, abajo: r.bottom, ancho: r.width, alto: r.height };
  };
  const estilo = getComputedStyle(firma);
  return {
    existe: Boolean(firma),
    posicion: estilo.position,
    display: estilo.display,
    visibilidad: estilo.visibility,
    opacidad: Number(estilo.opacity),
    textoAutor: autor.innerText,
    textoVersion: version.innerText,
    tamanoAutor: parseFloat(getComputedStyle(autor).fontSize),
    tamanoVersion: parseFloat(getComputedStyle(version).fontSize),
    firma: caja(firma),
    autor: caja(autor),
    version: caja(version),
    ventana: { ancho: window.innerWidth, alto: window.innerHeight }
  };
}

function desplazarA(fraccion) {
  const elemento = document.scrollingElement;
  elemento.scrollTop = fraccion * (elemento.scrollHeight - elemento.clientHeight);
}

function medirSolapes() {
  const firma = document.querySelector('firma-medivoz').getBoundingClientRect();
  const reserva = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reserva-firma')) || 0;
  const recorte = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight - reserva };
  const cruza = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const visible = (r) => ({
    left: Math.max(r.left, recorte.left),
    right: Math.min(r.right, recorte.right),
    top: Math.max(r.top, recorte.top),
    bottom: Math.min(r.bottom, recorte.bottom)
  });
  const controles = [...document.querySelectorAll('button, input, select, [contenteditable="true"]')]
    .filter((el) => {
      const r = visible(el.getBoundingClientRect());
      return r.right > r.left && r.bottom > r.top && cruza(r, firma);
    })
    .map((el) => el.id || el.title || el.className || el.tagName);
  const tarjeta = visible(document.querySelector('.card').getBoundingClientRect());
  return {
    controles,
    tarjeta: tarjeta.right > tarjeta.left && tarjeta.bottom > tarjeta.top && cruza(tarjeta, firma),
    reserva,
    ventana: { ancho: window.innerWidth, alto: window.innerHeight },
    firma: { derecha: firma.right, abajo: firma.bottom, izquierda: firma.left, arriba: firma.top }
  };
}

const resoluciones = [
  [320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [540, 720],
  [768, 1024], [844, 390], [1024, 768], [1100, 700], [1101, 700], [1366, 768]
];

for (const [ancho, alto] of resoluciones) {
  describe(`Firma sin superposición a ${ancho}x${alto}`, () => {
    it('queda fija en la esquina inferior izquierda, sin barra reservada, y al final del scroll no cubre controles ni contenido', async () => {
      await navegador.configurarVista({ ancho, alto, movil: ancho <= 520 });
      await navegador.ir(servidor.url);
      await navegador.evaluar(() => {
        const registros = Array.from({ length: 6 }, (_, i) => ({
          id: 1000 + i,
          doctor: 'Médico Ficticio',
          patient: 'Paciente Ficticio ' + i,
          text: 'Texto ficticio de prueba ' + i,
          time: '01-01-26 10:0' + i
        }));
        localStorage.setItem('mediVozHistory', JSON.stringify(registros));
      });
      await navegador.ir(servidor.url);
      await navegador.esperarCondicion(() => document.querySelectorAll('.history-item').length === 6, 'historial cargado');
      for (let paso = 0; paso <= 20; paso++) {
        await navegador.evaluar(desplazarA, paso / 20);
        const s = await navegador.evaluar(medirSolapes);
        const etiqueta = `scroll ${paso / 20}`;
        assert.ok(s.firma.izquierda <= MARGEN_ESQUINA, etiqueta + ': fuera de la esquina izquierda');
        assert.ok(s.ventana.alto - s.firma.abajo <= MARGEN_ESQUINA, etiqueta + ': fuera de la esquina inferior');
        assert.ok(s.firma.derecha < s.ventana.ancho / 2, etiqueta + ': la firma cruza el centro horizontal');
      }
      await navegador.evaluar(desplazarA, 1);
      const alFinal = await navegador.evaluar(medirSolapes);
      assert.deepEqual(alFinal.controles, [], 'al final del desplazamiento la firma no debe quedar sobre controles');
      assert.equal(alFinal.tarjeta, false, 'al final del desplazamiento la firma no debe quedar sobre el contenido');
      assert.ok(alFinal.reserva <= ALTURA_MAXIMA_RESERVA, `reserva inferior excesiva: ${alFinal.reserva}px`);
      assert.ok(alFinal.reserva === 0 || alFinal.ventana.alto - alFinal.firma.arriba <= alFinal.reserva + 1, 'la reserva no alcanza para la firma');
      const sobrante = await navegador.evaluar(() => {
        const elemento = document.scrollingElement;
        return { desborde: elemento.scrollWidth > elemento.clientWidth };
      });
      assert.equal(sobrante.desborde, false, 'hay desplazamiento horizontal');
      await navegador.evaluar(() => localStorage.clear());
    });
  });
}

for (const vista of vistas) {
  describe(`Firma flotante en ${vista.nombre}`, () => {
    beforeEach(async () => {
      await navegador.configurarVista(vista);
      await navegador.ir(servidor.url);
      await navegador.esperarCondicion(() => Boolean(document.querySelector('firma-medivoz .firma-medivoz__autor')), 'firma renderizada');
    });

    it('muestra exactamente el texto "by Chiguin"', async () => {
      const medida = await navegador.evaluar(medirFirma);
      assert.equal(medida.textoAutor, TEXTO_FIRMA);
      const crudo = await navegador.evaluar(() => document.querySelector('.firma-medivoz__autor').textContent);
      assert.equal(crudo, TEXTO_FIRMA);
    });

    it('muestra la versión 2.4.0 tomada de config.js', async () => {
      const medida = await navegador.evaluar(medirFirma);
      const configuracion = await navegador.evaluar(() => window.MEDIVOZ_CONFIG.version);
      assert.equal(configuracion, VERSION_ESPERADA);
      assert.equal(medida.textoVersion, 'v' + VERSION_ESPERADA);
    });

    it('está visible', async () => {
      const m = await navegador.evaluar(medirFirma);
      assert.notEqual(m.display, 'none');
      assert.equal(m.visibilidad, 'visible');
      assert.ok(m.opacidad >= 0.5, 'opacidad demasiado baja: ' + m.opacidad);
      assert.ok(m.firma.ancho > 20 && m.firma.alto > 10, 'tamaño visible insuficiente');
      assert.ok(m.firma.izquierda >= 0 && m.firma.arriba >= 0);
      assert.ok(m.firma.derecha <= m.ventana.ancho && m.firma.abajo <= m.ventana.alto);
    });

    it('usa posicionamiento fijo', async () => {
      const m = await navegador.evaluar(medirFirma);
      assert.equal(m.posicion, 'fixed');
    });

    it('permanece en la esquina inferior izquierda, sin centrarse, incluso al desplazarse', async () => {
      for (const fraccion of [0, 0.5, 1]) {
        await navegador.evaluar(desplazarA, fraccion);
        const m = await navegador.evaluar(medirFirma);
        assert.ok(m.firma.izquierda >= 0 && m.firma.izquierda <= MARGEN_ESQUINA, `${fraccion}: lejos del borde izquierdo`);
        assert.ok(m.ventana.alto - m.firma.abajo <= MARGEN_ESQUINA, `${fraccion}: lejos del borde inferior`);
        assert.ok(m.firma.derecha < m.ventana.ancho / 2, `${fraccion}: la firma cruza el centro horizontal`);
        assert.ok(m.firma.abajo <= m.ventana.alto, `${fraccion}: la firma sale por abajo`);
      }
    });

    it('no existe ninguna barra inferior de ancho completo reservada para la firma', async () => {
      const barra = await navegador.evaluar(() => {
        const pseudo = getComputedStyle(document.body, '::after');
        const sobreElBorde = document.elementsFromPoint(window.innerWidth / 2, window.innerHeight - 2);
        return { contenido: pseudo.content, posicion: pseudo.position, fondoVisible: sobreElBorde.some((e) => e !== document.documentElement && e.tagName !== 'FIRMA-MEDIVOZ' && getComputedStyle(e).position === 'fixed') };
      });
      assert.equal(barra.contenido === 'none' || barra.contenido === 'normal', true, 'body::after sigue generando una franja');
      assert.equal(barra.fondoVisible, false, 'hay un elemento fijo de ancho completo en el borde inferior');
    });

    it('tiene fondo translúcido, bordes redondeados y tipografía discreta', async () => {
      const estilo = await navegador.evaluar(() => {
        const e = getComputedStyle(document.querySelector('firma-medivoz'));
        return { fondo: e.backgroundColor, radio: parseFloat(e.borderTopLeftRadius), opacidad: Number(e.opacity) };
      });
      assert.match(estilo.fondo, /^rgba\(.*,\s*0?\.\d+\)$/);
      assert.ok(estilo.radio >= 8);
      assert.ok(estilo.opacidad < 1);
    });

    it('muestra la versión debajo, más pequeña y centrada respecto del texto de la firma', async () => {
      const m = await navegador.evaluar(medirFirma);
      assert.ok(m.version.arriba >= m.autor.abajo - 1, 'la versión no está debajo del texto');
      assert.ok(m.tamanoVersion < m.tamanoAutor, 'la versión no es más pequeña');
      const centroAutor = (m.autor.izquierda + m.autor.derecha) / 2;
      const centroVersion = (m.version.izquierda + m.version.derecha) / 2;
      assert.ok(Math.abs(centroAutor - centroVersion) <= 1.5, 'la versión no está centrada respecto de la firma');
    });

    it('no se duplica visualmente', async () => {
      const conteo = await navegador.evaluar(() => ({
        elementos: document.querySelectorAll('firma-medivoz').length,
        textosVisibles: document.body.innerText.split('by Chiguin').length - 1,
        textosTotales: document.body.textContent.split('by Chiguin').length - 1,
        versionesVisibles: document.body.innerText.split('v2.4.0').length - 1
      }));
      assert.equal(conteo.elementos, 1);
      assert.equal(conteo.textosVisibles, 1);
      assert.equal(conteo.textosTotales, 1);
      assert.equal(conteo.versionesVisibles, 1);
    });

    it('no intercepta clics ni toques', async () => {
      const m = await navegador.evaluar(() => getComputedStyle(document.querySelector('firma-medivoz')).pointerEvents);
      assert.equal(m, 'none');
    });

    it('resiste estilos que intenten ocultarla o moverla', async () => {
      await navegador.evaluar(() => {
        const estilo = document.createElement('style');
        estilo.textContent = 'firma-medivoz, [class*="firma"] { display:none; visibility:hidden; opacity:0; position:static; left:auto; right:0; bottom:auto; top:0; text-transform:uppercase; }';
        document.head.appendChild(estilo);
      });
      const m = await navegador.evaluar(medirFirma);
      assert.equal(m.posicion, 'fixed');
      assert.equal(m.visibilidad, 'visible');
      assert.notEqual(m.display, 'none');
      assert.equal(m.textoAutor, TEXTO_FIRMA);
      assert.ok(m.firma.izquierda <= MARGEN_ESQUINA && m.firma.derecha < m.ventana.ancho / 2 && m.ventana.alto - m.firma.abajo <= MARGEN_ESQUINA);
    });

    it('se restaura si el elemento es eliminado o duplicado', async () => {
      await navegador.evaluar(() => document.querySelector('firma-medivoz').remove());
      await navegador.esperarCondicion(() => document.querySelectorAll('firma-medivoz').length === 1, 'firma restaurada');
      await navegador.evaluar(() => document.body.appendChild(document.createElement('firma-medivoz')));
      await navegador.esperarCondicion(() => document.querySelectorAll('firma-medivoz').length === 1, 'duplicado retirado');
      const m = await navegador.evaluar(medirFirma);
      assert.equal(m.textoAutor, TEXTO_FIRMA);
    });
  });
}

function medirCruces() {
  const firma = document.querySelector('firma-medivoz').getBoundingClientRect();
  const cruza = (r) => r.width > 0 && r.height > 0 && r.left < firma.right && r.right > firma.left && r.top < firma.bottom && r.bottom > firma.top;
  const cruces = [...document.querySelectorAll('button, input, select, a, [contenteditable="true"]')]
    .filter((el) => el.checkVisibility() && cruza(el.getBoundingClientRect()))
    .map((el) => el.id || el.title || el.className || el.tagName);
  const recorrido = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const tramo = document.createRange();
  for (let nodo = recorrido.nextNode(); nodo; nodo = recorrido.nextNode()) {
    const padre = nodo.parentElement;
    if (!nodo.textContent.trim() || padre.closest('firma-medivoz, script, option, .toast')) continue;
    tramo.selectNodeContents(nodo);
    if ([...tramo.getClientRects()].some(cruza) && padre.checkVisibility()) cruces.push(nodo.textContent.trim().slice(0, 30));
  }
  return cruces;
}

const conMargenLateral = [[640, 360], [667, 375], [740, 360], [768, 1024], [844, 390], [932, 430], [1024, 768], [1100, 700]];

describe('Firma junto al contenido en pantallas intermedias', () => {
  for (const [ancho, alto] of conMargenLateral) {
    it(`a ${ancho}x${alto} no cubre controles ni texto en ningún punto del desplazamiento`, async () => {
      await navegador.configurarVista({ ancho, alto, movil: true });
      await navegador.ir(servidor.url);
      await navegador.esperarCondicion(() => Boolean(document.querySelector('pie-profesional .pie')), 'pie renderizado');
      const maximo = await navegador.evaluar(() => document.documentElement.scrollHeight - window.innerHeight);
      for (let posicion = 0; posicion <= maximo + 15; posicion += 16) {
        await navegador.evaluar((y) => window.scrollTo(0, y), Math.min(posicion, maximo));
        assert.deepEqual(await navegador.evaluar(medirCruces), [], 'posición ' + posicion);
      }
      assert.equal(await navegador.evaluar(() => document.documentElement.scrollWidth > window.innerWidth), false, 'hay desplazamiento horizontal');
    });
  }
});

describe('Margen lateral solo a la izquierda y firma compacta en pantallas intermedias', () => {
  const anchoMinimo = { '640x360': 510, '667x375': 540, '740x360': 610, '768x1024': 640, '844x390': 720, '932x430': 780, '1024x768': 780, '1100x700': 780 };
  for (const [ancho, alto] of conMargenLateral) {
    it(`a ${ancho}x${alto} conserva el ancho útil y la firma compacta`, async () => {
      await navegador.configurarVista({ ancho, alto, movil: true });
      await navegador.ir(servidor.url);
      const medida = await navegador.evaluar(() => {
        const firma = document.querySelector('firma-medivoz').getBoundingClientRect();
        const cuerpo = getComputedStyle(document.body);
        return {
          tarjeta: document.querySelector('.card').getBoundingClientRect().width,
          izquierda: parseFloat(cuerpo.paddingLeft),
          derecha: parseFloat(cuerpo.paddingRight),
          firmaIzquierda: firma.left,
          firmaAncho: firma.width,
          autor: parseFloat(getComputedStyle(document.querySelector('.firma-medivoz__autor')).fontSize),
          version: parseFloat(getComputedStyle(document.querySelector('.firma-medivoz__version')).fontSize)
        };
      });
      assert.ok(medida.tarjeta >= anchoMinimo[`${ancho}x${alto}`], 'ancho del contenido ' + medida.tarjeta);
      assert.equal(medida.izquierda, 104);
      assert.equal(medida.derecha, ancho >= 960 ? 68 : 16);
      assert.equal(medida.firmaIzquierda, 10);
      assert.ok(medida.firmaAncho <= 92, 'ancho de la firma ' + medida.firmaAncho);
      assert.deepEqual([medida.autor, medida.version], [13, 9]);
    });
  }
});

describe('Controles utilizables en teléfonos en vertical', () => {
  for (const [ancho, alto] of [[320, 568], [390, 844]]) {
    it(`a ${ancho}x${alto} todo control puede verse libre de la firma y los toques la atraviesan`, async () => {
      await navegador.configurarVista({ ancho, alto, movil: true });
      await navegador.ir(servidor.url);
      await navegador.esperarCondicion(() => Boolean(document.querySelector('pie-profesional .pie')), 'pie renderizado');
      const resultado = await navegador.evaluar(() => {
        const firma = document.querySelector('firma-medivoz');
        const controles = [...document.querySelectorAll('button, input, select, a, [contenteditable="true"]')]
          .filter((el) => el.checkVisibility() && !el.disabled && !el.closest('.navegacion-flotante'));
        const obstruidos = [];
        for (const control of controles) {
          control.scrollIntoView({ block: 'end' });
          const sello = firma.getBoundingClientRect();
          const caja = control.getBoundingClientRect();
          const x = Math.max(caja.left, sello.left) + 2;
          const y = Math.max(caja.top, sello.top) + 2;
          if (x < Math.min(caja.right, sello.right) && y < Math.min(caja.bottom, sello.bottom)) {
            const tocado = document.elementFromPoint(x, y);
            if (!control.contains(tocado)) obstruidos.push((control.id || control.className) + ' sin toque');
          }
          control.scrollIntoView({ block: 'center' });
          const centrado = control.getBoundingClientRect();
          const libre = firma.getBoundingClientRect();
          if (centrado.left < libre.right && centrado.right > libre.left && centrado.top < libre.bottom && centrado.bottom > libre.top) {
            obstruidos.push(control.id || control.className || control.tagName);
          }
        }
        return { total: controles.length, obstruidos, eventos: getComputedStyle(firma).pointerEvents };
      });
      assert.ok(resultado.total > 10);
      assert.deepEqual(resultado.obstruidos, []);
      assert.equal(resultado.eventos, 'none');
    });
  }
});

describe('Legibilidad de la firma en pantallas pequeñas', () => {
  for (const [ancho, alto] of [[320, 568], [390, 844], [844, 390]]) {
    it(`a ${ancho}x${alto} el fondo es casi opaco, sin mezclarse con el texto que pasa por debajo`, async () => {
      await navegador.configurarVista({ ancho, alto, movil: true });
      await navegador.ir(servidor.url);
      const estilo = await navegador.evaluar(() => {
        const e = getComputedStyle(document.querySelector('firma-medivoz'));
        return { opacidad: Number(e.opacity), fondo: Number(e.backgroundColor.split(',')[3].replace(')', '')) };
      });
      assert.ok(estilo.opacidad >= 0.95 && estilo.opacidad < 1, 'opacidad ' + estilo.opacidad);
      assert.ok(estilo.fondo >= 0.9 && estilo.fondo < 1, 'opacidad del fondo ' + estilo.fondo);
    });
  }
});

describe('Versión centralizada', () => {
  const raiz = path.resolve(__dirname, '..');
  const leer = (archivo) => fs.readFileSync(path.join(raiz, archivo), 'utf8');

  it('config.js declara la versión 2.4.0', () => {
    assert.match(leer('js/config.js'), /version:\s*'2.4.0'/);
  });

  it('la versión no está escrita en index.html, script.js ni styles.css', () => {
    for (const archivo of ['index.html', '404.html', 'js/script.js', 'js/firma.js', 'css/styles.css']) {
      assert.ok(!leer(archivo).includes('2.4.0'), `${archivo} contiene la versión escrita`);
    }
  });

  it('index.html contiene una sola firma y ninguna firma textual adicional', () => {
    const html = leer('index.html');
    assert.equal(html.split('<firma-medivoz').length - 1, 1);
    assert.ok(!html.includes('by Chiguin'));
  });
});
