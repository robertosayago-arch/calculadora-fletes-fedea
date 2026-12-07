# Guía: publicar la app y crear la base de datos

Son 5 pasos y llevan unos 20 minutos. Hacelos desde la computadora.

## 1. Publicar la página (GitHub Pages)

1. Entrá a https://github.com/robertosayago-arch/calculadora-fletes-fedea/settings
2. Abajo de todo, en **Danger Zone**, tocá **Change visibility**, elegí **Public** y confirmá. GitHub Pages gratis solo funciona con repos públicos. Las tarifas y el dólar quedan visibles, pero los campos no, porque están en tu planilla.
3. En el menú de la izquierda entrá a **Pages**. En **Source** elegí **Deploy from a branch**, rama **main**, carpeta **/ (root)**, y tocá **Save**.
4. En uno o dos minutos la app queda en: **https://robertosayago-arch.github.io/calculadora-fletes-fedea/**

Con esto la calculadora ya funciona (flete directo, partido, mapa, tarifa y dólar). Los pasos siguientes son para la base de campos y para editar plantas, destinos y contrafletes.

## 2. Crear la planilla y el script

1. Entrá a https://sheets.new y ponele de nombre **Calculadora de fletes – Base**.
2. Menú **Extensiones → Apps Script**.
3. Borrá todo lo que hay en `Código.gs` y pegá el contenido de este archivo:
   https://github.com/robertosayago-arch/calculadora-fletes-fedea/blob/main/apps-script/Code.gs (botón **Copy raw file**, arriba a la derecha del código).
4. Tocá el ícono de guardar (disquete).
5. Arriba, en el selector de funciones, elegí **configurarPlanilla** y tocá **Ejecutar**.
6. Google te va a pedir permisos: **Revisar permisos** → elegí tu cuenta → **Configuración avanzada** → **Ir a … (no seguro)** → **Permitir**. Es tu propio script; el aviso sale porque Google no lo revisó.
7. Volvé a la planilla: tienen que aparecer las hojas **Campos, Plantas, Destinos y Contrafletes**, con las 4 plantas, los 2 destinos y tus contrafletes.

## 3. Crear el ingreso con Google (ID de cliente)

Esto permite que cada comercial entre con su mail y que la app sepa quién cargó cada campo.

1. Entrá a https://console.cloud.google.com/ con tu cuenta de Google.
2. Arriba, en el selector de proyectos, **Proyecto nuevo** → nombre **Fletes Fedea** → **Crear**, y seleccionalo.
3. Entrá a https://console.cloud.google.com/auth/overview y tocá **Comenzar**:
   - Nombre de la app: **Fletes Fedea Granos**. Mail de asistencia: el tuyo.
   - Público: **Externo**.
   - Información de contacto: tu mail. Aceptá y tocá **Crear**.
4. En el menú de la izquierda, **Público** → **Publicar app** → **Confirmar**. Así puede entrar cualquier mail al que le compartas la planilla. No hace falta verificación porque solo pide nombre y mail.
5. En el menú de la izquierda, **Clientes** → **Crear cliente**:
   - Tipo de aplicación: **Aplicación web**. Nombre: **Calculadora**.
   - **Orígenes autorizados de JavaScript** → Agregar URI: `https://robertosayago-arch.github.io`
   - **Crear**. Copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`).
6. Volvé al Apps Script → ícono de engranaje (**Configuración del proyecto**) → abajo, **Propiedades del script** → **Agregar propiedad**:
   - Propiedad: `GOOGLE_CLIENT_ID`
   - Valor: el ID de cliente que copiaste → **Guardar**.

## 4. Publicar el script

1. En el Apps Script: **Implementar → Nueva implementación**.
2. Engranaje al lado de "Seleccionar tipo" → **Aplicación web**.
3. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier persona**.
4. **Implementar** y copiá la **URL de la aplicación web** (termina en `/exec`).

"Cualquier persona" es necesario para que la página pueda hablar con el script. Igual nadie puede leer ni guardar sin entrar con un mail al que le hayas compartido la planilla.

## 5. Pasame los dos datos

Mandame por el chat el **ID de cliente** y la **URL /exec** y los cargo en la app. Si preferís hacerlo vos, editá `js/config.js` en GitHub y completá `APPS_SCRIPT_URL` y `GOOGLE_CLIENT_ID`.

## Sumar comerciales

Compartí la planilla (botón **Compartir**) con el mail de cada comercial:

- **Lector**: puede usar la app completa (ver, cargar, editar y borrar campos) pero no tocar la planilla directo.
- **Editor**: además puede editar la planilla.

Para sacarle el acceso a alguien, quitalo de la planilla. Tarda hasta 5 minutos en aplicarse.

## Si cambiás el script más adelante

Después de pegar un código nuevo: **Implementar → Administrar implementaciones → lápiz → Versión: Nueva versión → Implementar**. Así la URL `/exec` sigue siendo la misma.
