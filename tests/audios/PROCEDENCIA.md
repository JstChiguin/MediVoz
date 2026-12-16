# Procedencia de los audios de prueba

Este directorio contiene cuatro archivos WAV que se usan únicamente en pruebas automatizadas (`tests/ia-local.test.js`), donde Chrome los reproduce como micrófono simulado:

* `dictado-corto.wav`
* `dictado-dosis.wav`
* `dictado-pausas.wav`
* `dictado-inyeccion.wav`

## Cómo se generaron

* Son **audio sintético**: voz producida por el servicio de síntesis de voz de Microsoft Edge mediante la biblioteca de terceros [edge-tts](https://github.com/rany2/edge-tts), con las voces `es-CL-CatalinaNeural` y `es-CL-LorenzoNeural`.
* El script `generar.py` los reproduce a partir de `referencias.json`. Convierte el resultado a WAV mono de 16 kHz, agrega pausas y normaliza el volumen.
* No contienen voz de ninguna persona real. Los textos son **clínicos y ficticios**, escritos para las pruebas, sin nombres ni datos de personas.

## Estado de los derechos de redistribución

* **No se dispone de una autorización expresa y verificada** para redistribuir el audio producido por ese servicio.
* La licencia de la biblioteca edge-tts cubre su código, no el audio que se obtiene del servicio. No se ha comprobado que los términos del servicio permitan redistribuir ese audio.
* Esto es una incertidumbre documentada, no una infracción comprobada.

## Alcance y uso

* Los archivos se usan solo para probar el reconocimiento de voz local. No forman parte de la aplicación publicada: `herramientas/construir-distribucion.js` no los incluye en `dist/`.
* El código propio de MediVoz no tiene licencia de reutilización, y esto incluye estos audios. Quien los reutilice debe verificar por su cuenta los términos del servicio de origen.
* Si el titular de los derechos o un tercero lo solicita, los archivos se retirarán o se sustituirán por audio de origen y licencia verificados.
* Los audios del corpus de `evaluacion/` (generados con el mismo servicio) no se versionan: están excluidos por `.gitignore` y deben generarse localmente.
