# Instrucciones para correr el proyecto

Este proyecto usa Vite + React. A continuación están los pasos para ejecutar la aplicación en Windows usando PowerShell (pwsh).

**Requisitos**
- Node.js (recomendado >= 16). Comprueba la versión con `node -v`.
- npm (viene con Node). Comprueba con `npm -v`.

**1) Abrir terminal en VS Code**
- Dentro de VS Code: abre la terminal integrada con `Ctrl + ` (acento grave) o menú `Terminal → New Terminal`.

**2) Ir a la carpeta del proyecto**
Si la terminal no está en la carpeta del proyecto, ejecuta (usa comillas si la ruta tiene espacios o caracteres especiales):

```powershell
cd "c:\Users\danie\OneDrive\Escritorio\Optimizaci-n_-Programaci-n-Linal-Final-main"
```

**3) Instalar dependencias (solo la primera vez)**
```powershell
npm install
```

**4) Ejecutar servidor de desarrollo**
```powershell
npm run dev
```

- Después de ejecutar `npm run dev` verás una salida similar a:
  `Local:   http://localhost:5173/`
- Abre esa URL en tu navegador.

**Comandos útiles adicionales**
- Compilar para producción:
```powershell
npm run build
```
- Ver una vista previa de la compilación producida:
```powershell
npm run preview
```
- Si el puerto por defecto está ocupado, inicia con otro puerto:
```powershell
npm run dev -- --port 5174
```

**Notas y solución de problemas**
- Si `npm install` falla por permisos o bloqueo de OneDrive, intenta cerrar sincronización de OneDrive o clonar el proyecto en una carpeta fuera de OneDrive (por ejemplo, `C:\repos`).
- Si la terminal no reconoce `node` o `npm`, asegúrate de que Node.js esté instalado y su ruta esté en la variable de entorno `PATH`. Reinicia VS Code después de instalar Node.
- Si recibes errores de dependencias incompatibles, comparte la salida de la terminal y te ayudo a resolverlos.

Si quieres, puedo ejecutar los comandos `npm install` y/o `npm run dev` desde aquí (necesitaré permiso para usar la terminal integrada). ¿Quieres que los ejecute ahora?

Autores:

Brayan Stiven Tobon
Daniel Andres Agudelo
Daniel Duque Rivera