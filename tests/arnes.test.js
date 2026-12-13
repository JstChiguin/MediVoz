const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ClienteCdp } = require('./ayudas/navegador');

function conexionFalsa() {
  const escuchas = {};
  return {
    addEventListener(tipo, escucha) { escuchas[tipo] = escucha; },
    send() {},
    cerrar() { escuchas.close(); },
    responder(mensaje) { escuchas.message({ data: JSON.stringify(mensaje) }); }
  };
}

describe('Arnés del navegador sin esperas indefinidas', () => {
  it('entrega la respuesta y no deja comandos pendientes', async () => {
    const conexion = conexionFalsa();
    const cliente = new ClienteCdp(conexion);
    const respuesta = cliente.enviar('Page.enable');
    conexion.responder({ id: 1, result: { listo: true } });
    assert.deepEqual(await respuesta, { listo: true });
    assert.equal(cliente.pendientes.size, 0);
  });

  it('si el navegador cierra la conexión sin contestar, rechaza lo pendiente y lo nuevo', async () => {
    const conexion = conexionFalsa();
    const cliente = new ClienteCdp(conexion);
    const pendiente = cliente.enviar('Browser.close');
    conexion.cerrar();
    await assert.rejects(pendiente, /cerró la conexión durante Browser\.close/);
    await assert.rejects(cliente.enviar('Page.enable'), /ya no está conectado: Page\.enable/);
  });

  it('si no llega respuesta, falla al vencer el límite indicando el comando', async () => {
    const cliente = new ClienteCdp(conexionFalsa(), 50);
    await assert.rejects(cliente.enviar('Runtime.evaluate'), /respuesta del navegador a Runtime\.evaluate/);
    assert.equal(cliente.pendientes.size, 0);
  });
});
