# photo-storage-b2 Specification

## Purpose

Proveer almacenamiento principal de fotos de cerveza en Backblaze B2 (API S3-compatible) con reintentos acotados, compatibilidad de lectura y borrado con fotos legacy en Vercel Blob, y visibilidad clara de estado y errores de almacenamiento.

## Requirements

### Requirement: Subida de fotos a Backblaze B2 como proveedor principal
El sistema SHALL almacenar nuevas fotos de cervezas en Backblaze B2 mediante su API S3-compatible cuando las variables `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID` y `B2_APPLICATION_KEY` estén configuradas y no exista un binding nativo Cloudflare R2 activo, priorizando B2 sobre Vercel Blob y Cloudinary.

#### Scenario: Subida exitosa a Backblaze B2
- **WHEN** `uploadBeerPhoto()` recibe una imagen JPEG, PNG o WebP válida con Backblaze B2 configurado
- **THEN** firma la petición `PUT` mediante AWS SigV4 con `Content-Type` y `Cache-Control: public, max-age=31536000, immutable`, sube el objeto bajo `beerdex/photos/<uuid>.<ext>` con un máximo de 2 intentos totales y timeout de 10 s, y devuelve la URL pública construida con `B2_PUBLIC_URL_BASE` (o el endpoint público del bucket)

#### Scenario: Fallo del servicio Backblaze B2 en subida
- **WHEN** Backblaze B2 devuelve error HTTP (`4xx`/`5xx`) o agota el timeout tras el límite de intentos
- **THEN** `uploadBeerPhoto()` lanza un `HttpError` con estado `503` y detalle `{ storageUnavailable: true }` en lugar de propagar un error `500` genérico

### Requirement: Compatibilidad legacy con fotos en Vercel Blob y borrado multiproveedor
El sistema SHALL mantener la lectura y el borrado de fotos previamente almacenadas en Vercel Blob (`blob.vercel-storage.com`) mientras utiliza Backblaze B2 para nuevas subidas, y SHALL borrar objetos en Backblaze B2 cuando se elimina una foto de B2.

#### Scenario: Borrado de cuenta con mezcla de fotos B2 y Vercel Blob
- **WHEN** `deleteStoredPhoto(photoUrl)` se invoca para una URL de Backblaze B2 y otra de `blob.vercel-storage.com`
- **THEN** envía una petición firmada `DELETE` a Backblaze B2 para la URL de B2 y llama a `del()` de `@vercel/blob` para la URL legacy de Vercel Blob (si `BLOB_READ_WRITE_TOKEN` está configurado) sin fallar si el recurso ya no existe

#### Scenario: Reporte de proveedor activo en healthcheck y CSP web
- **WHEN** Backblaze B2 está configurado y un cliente consulta `GET /api/health` o carga imágenes desde la PWA en Vercel
- **THEN** `GET /api/health` responde `storage: "b2"` y `app/vercel.json` permite cargar imágenes desde `https://*.backblazeb2.com` y `https://*.public.blob.vercel-storage.com` en la cabecera `Content-Security-Policy`
