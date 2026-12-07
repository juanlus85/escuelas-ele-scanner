# Escuelas ELE Scanner

Web protegida con contraseña para analizar webs de escuelas de español con **n8n + IA**.

1. Subes una URL o un CSV con varias URLs.
2. La web las envía a n8n.
3. Para cada escuela, n8n descarga la portada y hasta 7 páginas relevantes (precios, cursos, aviso legal, acreditaciones, alojamiento, actividades…).
4. Un modelo de IA (por defecto **Claude Sonnet 5.5**) extrae los datos estructurados siguiendo un prompt editable en n8n.
5. Los datos se guardan en el **Data Table** `escuelas_ele` de n8n y se ven en la web (tabla, filtros, ficha de detalle y exportación a CSV).

```
Web (Plesk/Node.js) ──POST /webhook/escuelas-ele/escanear──▶ n8n: Escáner ──▶ Data Table escuelas_ele
        ▲                                                                              │
        └──────────── GET /webhook/escuelas-ele/listar ◀── n8n: API web ◀─────────────┘
```

## Contenido

| Ruta | Qué es |
|---|---|
| `app.js` | Servidor Express (archivo de arranque para Plesk) |
| `web/` | Interfaz web (solo accesible tras iniciar sesión) |
| `public/` | Carpeta vacía: raíz del documento en Plesk |
| `.env.example` | Plantilla de configuración (contraseña, URL de n8n, clave) |
| `n8n/escuelas-ele-escaner.json` | Workflow de n8n que rastrea las webs y extrae los datos |
| `n8n/escuelas-ele-api.json` | Workflow de n8n que sirve los datos a la web (listar y borrar) |
| `n8n/columnas-tabla.json` | Columnas del Data Table |
| `n8n/src/` | Código de los nodos y copia del prompt (solo para regenerar los JSON con `npm run build:n8n`) |

---

## 1. Configurar n8n

Requisitos: una versión de n8n con **Data Tables** (1.113 o posterior; mejor la más reciente) y una clave de API de Anthropic (console.anthropic.com).

1. **Crear la credencial de los webhooks.** En n8n ve a *Credentials → Add credential → Header Auth*:
   - Name: `X-Api-Key`
   - Value: una clave larga y aleatoria. Es la misma que pondrás en `N8N_WEBHOOK_KEY` del `.env`.
   - Nombre de la credencial: `Escuelas ELE – clave web`.
2. **Crear la credencial de Anthropic:** *Add credential → Anthropic*, con tu API key.
3. **Importar los dos workflows.** Ve a *Workflows → Import from file* e importa `n8n/escuelas-ele-escaner.json` y `n8n/escuelas-ele-api.json`.
4. **Asignar las credenciales** a estos nodos:
   - en el workflow Escáner, el nodo *Webhook escanear* (Header Auth) y el nodo *Claude* (Anthropic);
   - en el workflow API web, los nodos *Webhook listar* y *Webhook borrar* (Header Auth).
5. **Crear la tabla (una sola vez):** abre el workflow *Escáner* y ejecuta el disparador manual **"Crear tabla (ejecutar una vez)"**. Esto crea el Data Table `escuelas_ele` con todas las columnas.
   - Si tu versión de n8n no tiene la operación "Create table", créala a mano en *Overview → Data Tables* con las columnas de `n8n/columnas-tabla.json`. Todas son de tipo *String*, salvo `precio_desde`, que es *Number*.
6. **Revisar los nodos Data table.** Si alguno aparece en rojo, ábrelo y elige la tabla `escuelas_ele` en *Data table → From list*.
7. **Activar (publicar) los dos workflows.** Las URLs de producción serán:
   - `https://TU-N8N/webhook/escuelas-ele/escanear`
   - `https://TU-N8N/webhook/escuelas-ele/listar`
   - `https://TU-N8N/webhook/escuelas-ele/borrar`

## 2. Instalar la web en Plesk

1. **Dominio o subdominio.** Crea, por ejemplo, `escuelas.tudominio.com` y activa el SSL (Let's Encrypt).
2. **Descargar el código.** Tienes dos opciones:
   - Con la extensión **Git** de Plesk: *Git → Añadir repositorio remoto* `https://github.com/juanlus85/escuelas-ele-scanner.git`. Como el repo es privado, Plesk te muestra una clave SSH: añádela en GitHub en *Settings → Deploy keys* y usa la URL SSH `git@github.com:juanlus85/escuelas-ele-scanner.git`.
   - Por SSH: `git clone git@github.com:juanlus85/escuelas-ele-scanner.git` dentro de la carpeta del dominio.
3. **Configurar Node.js** (extensión *Node.js* del dominio):
   - Raíz de la aplicación: la carpeta del repo
   - Raíz del documento: `<carpeta del repo>/public` (está vacía a propósito, para que nada se sirva sin contraseña)
   - Archivo de inicio de la aplicación: `app.js`
   - Modo de aplicación: `production`
   - Pulsa **Habilitar Node.js** y luego **NPM install**.
4. **Crear el `.env`.** En la carpeta del repo copia `.env.example` como `.env` (con el Administrador de archivos o por SSH: `cp .env.example .env`) y rellena:
   - `APP_PASSWORD=1469`
   - `N8N_BASE_URL=https://tu-n8n.tudominio.com`
   - `N8N_WEBHOOK_KEY=` la misma clave de la credencial Header Auth
   - `SESSION_SECRET=` una cadena larga aleatoria
5. Pulsa **Reiniciar aplicación**.

### Actualizar
```bash
git pull
npm install      # solo si cambia package.json
```
Después pulsa *Reiniciar aplicación* en Plesk (o ejecuta `mkdir -p tmp && touch tmp/restart.txt`).

### Probar en local
```bash
cp .env.example .env   # y edítalo
npm install
npm start              # http://localhost:3000
```

---

## 3. Uso

- **URLs:** pega una por línea. Con o sin `https://`, se normalizan y se quitan los duplicados.
- **CSV:** se detectan las URLs de cualquier columna.
- **Modo lector (Jina):** úsalo para las webs hechas con JavaScript (Wix, React…) que salen como *Sin contenido*. Descarga las páginas a través de `r.jina.ai`, que es gratuito con límite de unas 20 peticiones por minuto sin clave.
- Cada escuela tarda entre **30 y 90 s**. La web muestra cuántas siguen en proceso y se actualiza sola cada 15 s.
- En la **ficha** de cada escuela (haz clic en la fila) ves todos los campos, la tabla de precios, los campos nuevos que añadas y las páginas analizadas. También puedes *Volver a analizar* o *Borrar*.
- **Exportar CSV** descarga las filas filtradas, separadas por `;` y con codificación UTF-8 para Excel.
- Volver a analizar una URL **actualiza** su fila: el upsert se hace por `url`.

## 4. Editar el prompt y añadir campos

El prompt está en el nodo **Extraer datos (IA)** del workflow *Escáner*, en *Messages → System*. Contiene las reglas y una **plantilla JSON** con todos los campos y su descripción.

Para **añadir un campo** (por ejemplo `numero_alumnos_por_clase`):

1. Añádelo a la plantilla JSON del prompt con su descripción. Con esto basta: se guardará en la columna `datos_json` y aparecerá en la ficha de la web, en "Campos adicionales".
2. *(Opcional)* Si además quieres verlo como columna propia del Data Table, para filtrar o exportar:
   - crea la columna en la tabla `escuelas_ele`;
   - añade su nombre a la lista `COLUMNAS` al principio del nodo **Preparar fila**.

Otros ajustes:
- **Nº de páginas por escuela:** `MAX_PAGINAS` en el nodo *Preparar URLs*.
- **Qué subpáginas se eligen:** `REGLAS` (palabras clave y pesos) en el nodo *Elegir subpáginas*.
- **Cuánto texto se envía a la IA:** `MAX_TOTAL` en el nodo *Unir contenido* (60.000 caracteres por defecto).

## 5. Modelo de IA

Por defecto se usa **Claude Sonnet 5.5** (`claude-sonnet-5-5`) con temperatura 0. Se eligió por tres motivos:
- extrae bien tablas de precios desordenadas;
- distingue entre "no consta" y "no";
- lee webs en varios idiomas.

Para abaratar el análisis de muchas escuelas, cambia en el nodo *Claude* el modelo a **Claude Haiku 5.5** (`claude-haiku-5-5`). También puedes sustituir el nodo por otro modelo de chat (OpenAI, Gemini…), porque el resto del flujo no depende del proveedor.

Cada escuela consume aproximadamente entre 10.000 y 20.000 tokens de entrada.

## 6. Limitaciones conocidas

- Los **PDF** (folletos de precios) no se leen.
- Algunas webs bloquean robots (Cloudflare). Saldrán como *Sin contenido*; prueba el modo Jina.
- La IA solo extrae lo que está escrito en las páginas descargadas. Si un dato está en una página que no se eligió, sube `MAX_PAGINAS` o añade palabras clave en `REGLAS`.
- La contraseña es corta: la web bloquea durante 10 minutos tras 5 intentos fallidos. Usa siempre HTTPS.
