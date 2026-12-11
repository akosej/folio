# Folio · Visor PDF

Aplicación local para Windows hecha con Go + Wails, TypeScript y PDF.js.
Vista de libro con portada, dobles páginas, sombras y giro 3D de hojas.

## Uso

Todos los controles están en la barra inferior. El libro ocupa el resto de la ventana, sin cabecera ni filas intermedias de controles.

- Abre `build/bin/visorPDF.exe` y pulsa **Abrir PDF**.
- Avanza con los botones, las flechas del teclado o arrastrando una esquina exterior del libro. La hoja sigue el gesto; si la sueltas antes de avanzar lo suficiente, vuelve a su sitio.
- Escribe un número de página y pulsa Enter para saltar.
- Pulsa **Automático** para pasar las hojas sin intervenir y **Pausar** para detenerlo. Intervalo predeterminado: **10 segundos**, configurable entre 1 y 86400 segundos y guardado para la próxima sesión si el almacenamiento local está disponible.
- El tiempo empieza de nuevo al terminar cada cambio de página. Se suspende con la ventana oculta y se detiene al final del libro, al abrir otro archivo o ante un error de renderizado.
- Activa **Sin animaciones** si lo prefieres; respeta inicialmente la preferencia de movimiento reducido del sistema.
- Los PDF con contraseña solicitan la clave sin guardarla. Los archivos no se suben a ningún servidor.
- Límite por archivo: 150 MB. Solo se sirven archivos elegidos expresamente en el diálogo nativo.
- La caché de imágenes conserva la doble página actual y las dos dobles páginas vecinas.

## Desarrollo

Requisitos: Go, Node.js 22.13 o superior compatible con PDF.js, Wails CLI 2 y WebView2.

```powershell
wails dev
```

## Pruebas y compilación

```powershell
go test ./...
go vet ./...
cd frontend
npm ci
npm test
npm run build
cd ..
wails build
```

Tras cambios en Go o en el frontend, hay que recompilar y reiniciar el ejecutable para verlos fuera de `wails dev`.

## Alcance de esta primera versión

La hoja se pliega desde una esquina con reverso, pliegue diagonal iluminado y sombra sobre la página inferior. El arrastre es interactivo; botones y teclado reproducen el mismo efecto automáticamente.
Las páginas se renderizan en canvas: no hay selección de texto, búsqueda, anotaciones ni lectura accesible del contenido interno del PDF.
La navegación sí tiene etiquetas, foco, teclado y anuncios de estado.
