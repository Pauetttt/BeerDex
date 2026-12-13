# android-scanner-torch Specification

## Purpose

Asegurar que el botón de linterna del escáner de códigos de barras y captura de fotos funcione de manera fiable y predecible en dispositivos Android tanto en PWA Chrome como en la aplicación nativa Expo.

## Requirements

### Requirement: Detección y control fiable de linterna en Android PWA Chrome
El componente `WebBarcodeScanner.web.tsx` SHALL detectar la capacidad `torch` solo después de que el stream de vídeo esté activo y reproduciendo frames, sin ocultar permanentemente el control ante errores transitorios de `applyConstraints`.

#### Scenario: Apertura de cámara trasera en Android Chrome con linterna
- **WHEN** `WebBarcodeScanner` adquiere la cámara trasera y `waitForVideoReady` finaliza con frames reales
- **THEN** evalúa `videoTrack.getCapabilities()` tras tener vídeo activo (con reevaluación diferida si aún no está poblado), activa `torchSupported` cuando `caps.torch` o `fillLightMode` incluyen flash/torch, y renderiza el botón de Linterna

#### Scenario: Encendido y apagado de linterna con fallback de constraints
- **WHEN** el usuario pulsa el botón de Linterna en Android Chrome
- **THEN** aplica `{ advanced: [{ torch: next }] }` con fallback a `{ torch: next }`; si ocurre un fallo puntual, muestra un aviso temporal sin deshabilitar permanentemente el botón salvo que el hardware confirme no soportar `torch`

#### Scenario: Limpieza de linterna al cerrar o reiniciar la cámara
- **WHEN** el componente se desmonta, detecta un código de barras o reinicia la cámara
- **THEN** apaga el torch si estaba activo antes de detener las pistas del `MediaStream` y resetea el estado `torchOn` a `false`

### Requirement: Control y visibilidad de linterna en Android nativo Expo
Las pantallas `scan.tsx` y `TabernaQuickScannerModal.tsx` SHALL renderizar el botón de linterna por encima de `CameraView` en Android y mantener el estado `torchOn` sincronizado con el ciclo de vida de la cámara y capturas de foto.

#### Scenario: Renderizado y pulsación sobre CameraView en Android nativo
- **WHEN** el usuario abre el escáner nativo en `scan.tsx` (Paso 1 o Paso 2) o en `TabernaQuickScannerModal.tsx`
- **THEN** el botón de linterna se muestra siempre por encima del `PreviewView` nativo con `zIndex` y `elevation` explícitos y responde al toque activando/desactivando `enableTorch`

#### Scenario: Reseteo y consistencia tras capturar foto o reiniciar escáner
- **WHEN** el usuario reinicia el escáner (`handleResetToScan` / `resetScanner`), cambia de paso (`scan` → `validating` → `photo`) o cierra el modal de Taberna
- **THEN** `torchOn` se resetea de forma consistente para evitar desincronización entre el icono activo y el LED físico de CameraX
