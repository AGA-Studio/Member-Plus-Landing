# Despliegue de la landing

La landing y la aplicación comparten `https://memberplus.neyzt.org`. Son **dos
contenedores distintos** en el proyecto `Member+` de Coolify y quien reparte el
tráfico es el proxy de la instancia (Traefik v3.7): cada app declara sus propias
rutas y el router con la regla más específica gana.

| Ruta | La atiende |
|---|---|
| `/`, `/privacidad`, `/terminos`, `/en*` | landing (nginx, esta imagen) |
| `/_astro/*`, `/screens/*`, los `.webp` de `/brand/`, `robots.txt`, `sitemap.xml`, iconos | landing |
| `/login`, `/panel`, `/clientes`, `/niveles`, `/movimientos`, `/usuarios`, `/configuracion`, `/plataforma`, `/caja`, `/imprimir`, `/tarjeta`, `/sin-conexion` | frontend (Next) |
| `/api/*`, `/_next/*` | frontend (Next; `/api` lo reenvía al API) |

## Por qué el reparto no sale del campo *Domains*

Coolify genera un router por cada dominio del campo, siempre con la regla
`Host(...) && PathPrefix(<ruta del dominio>)`. Si el router de producción de la
landing saliera de ahí, quedaría empatado con el del frontend (misma regla, misma
prioridad) y el reparto dependería del orden en que Traefik cargue los dos
contenedores — que cambia en cada deploy.

Por eso el router de producción **se declara a mano** en *Custom Labels*, con
`priority=100` y la lista exacta de rutas: el frontend conserva su
`PathPrefix(/)` y solo atiende lo que la landing no reclama.

El campo *Domains* sí lleva `https://memberplus.neyzt.org`, pero **el proxy de
producción no lo usa**: con *Readonly labels* apagado Coolify respeta las labels
personalizadas y no las regenera (`$regenerateLabels` en
`ApplicationsController` solo corre con el toggle encendido). El valor existe por
una razón concreta: Coolify deriva el dominio de cada preview del dominio de la
app —`generate_preview_fqdn()` no genera nada si está vacío—, así que sin él las
previews por PR no tendrían host.

**No encender *Readonly labels*.** Al guardar cualquier ajuste con ese toggle
encendido, Coolify reemplaza las labels personalizadas por las que genera desde
*Domains* —incluido un `PathPrefix(/)`— y el reparto del host se rompe. Revertir
es vaciar *Domains* y redesplegar.

## Configuración de la app en Coolify

Aplicación tipo **Docker Image** en el proyecto `Member+`:

| Campo | Valor |
|---|---|
| Image | `ghcr.io/aga-studio/member-plus-landing:latest` |
| Puerto expuesto | `80` |
| Dominios | `https://memberplus.neyzt.org` (lo usan las previews; el proxy de producción no, ver arriba) |
| Readonly labels | **apagado** (si no, no se pueden agregar las labels) |
| Healthcheck | vacío: la imagen ya declara `HEALTHCHECK` |
| Preview URL template | `{{pr_id}}-landing.neyzt.org` |

Y estas labels (Application → *Custom Labels*):

```text
traefik.enable=true
traefik.http.services.landing.loadbalancer.server.port=80
traefik.http.routers.landing-https.rule=Host(`memberplus.neyzt.org`) && (Path(`/`) || Path(`/en`) || PathPrefix(`/en/`) || Path(`/privacidad`) || PathPrefix(`/privacidad/`) || Path(`/terminos`) || PathPrefix(`/terminos/`) || PathPrefix(`/_astro/`) || PathPrefix(`/screens/`) || Path(`/robots.txt`) || Path(`/sitemap.xml`) || Path(`/favicon.ico`) || Path(`/icon.png`) || Path(`/apple-icon.png`) || Path(`/brand/icon-on-dark.webp`) || Path(`/brand/icon-on-light.webp`) || Path(`/brand/logo-on-dark.webp`))
traefik.http.routers.landing-https.entryPoints=https
traefik.http.routers.landing-https.priority=100
traefik.http.routers.landing-https.tls=true
traefik.http.routers.landing-https.tls.certresolver=letsencrypt
traefik.http.routers.landing-https.service=landing
```

El router de la landing **no** lleva el middleware de `X-Robots-Tag`: el sitio se
indexa. La app del frontend sí lo lleva (Coolify → *Search Engine Indexing*
encendido), de modo que `/login`, `/panel`, `/caja` y `/tarjeta/*` quedan fuera
del índice sin tocar el código.

## Previews por PR

`.github/workflows/preview.yml` publica la etiqueta `pr-<n>` en GHCR y pide la
preview a Coolify en `https://<n>-landing.neyzt.org`; al cerrar el PR la borra.
Es el mismo mecanismo que el del frontend, con dos diferencias:

| | Frontend | Landing |
|---|---|---|
| Host de la preview | `<n>-memberplus.neyzt.org` | `<n>-landing.neyzt.org` |
| Build | sin argumentos | `SITE_URL` con el host de la preview |

`SITE_URL` es `ARG` del `Dockerfile`: de ahí salen el canonical, las etiquetas
`hreflang`, `robots.txt` y `sitemap.xml`. Sin ese argumento la preview anunciaría
el dominio de producción como propio. Por eso el host está escrito en dos
lugares que tienen que coincidir: el `PREVIEW_URL` del workflow y el *Preview URL
template* de la app.

El host va a un nivel bajo el wildcard: dos niveles no negocian TLS con el
certificado Universal de Cloudflare. Coolify marca **todas** las previews como
`noindex` (`X-Robots-Tag`), y el contenedor de preview no hereda las labels de
producción (`previewCustomLabels()` descarta todo `traefik.*` y `caddy*`), así que
nunca reclama `memberplus.neyzt.org`.

La preview sirve **solo** el sitio estático: los enlaces al login
(`src/config/site.ts`) apuntan a producción, así que el flujo de la app se prueba
en la preview del frontend.

## Verificación

```bash
# La landing responde y se puede indexar
curl -sI https://memberplus.neyzt.org/ | grep -E 'HTTP/|X-Robots-Tag|Cache-Control'
curl -s https://memberplus.neyzt.org/ | grep -o '<link rel="canonical"[^>]*>'
curl -s https://memberplus.neyzt.org/robots.txt

# La app sigue viva y sí va marcada como noindex
curl -sI https://memberplus.neyzt.org/login | grep -E 'HTTP/|X-Robots-Tag'
curl -s -o /dev/null -w 'auth/me %{http_code}\n' https://memberplus.neyzt.org/api/v1/auth/me   # 401: el proxy llega al API
curl -s -o /dev/null -w 'health %{http_code}\n' https://api-memberplus.neyzt.org/health

# Un asset de la landing no debe servirse desde el frontend
curl -s -o /dev/null -w '%{http_code}\n' https://memberplus.neyzt.org/screens/panel-es.webp

# Una preview por PR (sustituye 123 por el número del PR): sirve el sitio, va
# noindex y su canonical es el host de la preview, no el de producción
curl -sI https://123-landing.neyzt.org/ | grep -E 'HTTP/|X-Robots-Tag|Server'
curl -s https://123-landing.neyzt.org/ | grep -o '<link rel="canonical"[^>]*>'
```

## Rollback

Como el frontend sigue siendo el dueño del host, revertir la landing es apartar su
app: apagar el contenedor (o cambiar el tag a un `sha-<7>` anterior) y `/` vuelve a
redirigir a `/login` en el siguiente request. No hay que tocar el frontend ni DNS.
