const fs = require('fs');
const childProcess = require('child_process');

const registro = process.env.MEDIVOZ_REGISTRO_ARRANQUE;
const codigo = process.env.MEDIVOZ_FALLO_ARRANQUE;
const leerOriginal = fs.readFileSync;
const lanzarOriginal = childProcess.spawn;

childProcess.spawn = function (ejecutable, argumentos, opciones) {
  const proceso = lanzarOriginal.call(this, ejecutable, argumentos, opciones);
  const perfil = (argumentos || []).find((a) => String(a).startsWith('--user-data-dir='));
  if (perfil) fs.appendFileSync(registro, JSON.stringify({ pid: proceso.pid, perfil: perfil.slice(perfil.indexOf('=') + 1) }) + '\n');
  return proceso;
};

fs.readFileSync = function (ruta, ...resto) {
  if (String(ruta).endsWith('DevToolsActivePort')) {
    throw Object.assign(new Error(codigo + ': fallo de arranque simulado'), { code: codigo });
  }
  return leerOriginal.call(this, ruta, ...resto);
};
