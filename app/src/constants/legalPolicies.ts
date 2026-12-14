import { LegalPoliciesResponse } from '../types/api';

export const FALLBACK_LEGAL_VERSION = '2026-04-v1';

export const FALLBACK_LEGAL_POLICIES: LegalPoliciesResponse = {
  version: FALLBACK_LEGAL_VERSION,
  lastUpdated: '2026-04-14',
  owner: 'Equipo BeerDex',
  contactEmail: 'beerdexoficial@gmail.com',
  jurisdiction: 'España / Unión Europea (RGPD y LOPDGDD)',
  policies: [
    {
      id: 'privacy',
      title: 'Política de Privacidad y Protección de Datos',
      shortTitle: 'Privacidad',
      summary:
        'Cómo recogemos, utilizamos, almacenamos y protegemos tus datos personales conforme al RGPD y la LOPDGDD.',
      sections: [
        {
          heading: '1. Responsable del tratamiento',
          body: 'El responsable del tratamiento de los datos recabados en BeerDex es Equipo BeerDex (contacto: beerdexoficial@gmail.com). Marco aplicable: España / Unión Europea (RGPD y LOPDGDD).',
        },
        {
          heading: '2. Datos que recopilamos',
          body: 'Recopilamos tu dirección de correo electrónico, nombre de usuario, contraseña almacenada mediante hash seguro, fotografías de cervezas que decides subir, valoraciones, notas de cata, relaciones de amistad aceptadas, pertenencia a Tabernas y, si las activas voluntariamente, tus suscripciones Web Push.',
        },
        {
          heading: '3. Proveedores y encargados del tratamiento',
          body: 'Utilizamos Neon (PostgreSQL), Vercel (web y API), Backblaze B2 / Vercel Blob (fotos), Google Gemini / Cloudflare Workers AI (verificación visual en vivo del envase en el escáner; no se publica) y correo transaccional para verificación/recuperación.',
        },
        {
          heading: '4. Visibilidad social y supresión',
          body: 'Tus fotos, valoraciones y última subida del Feed solo son visibles para amigos aceptados. Puedes eliminar tu cuenta y todas tus fotos en cualquier momento desde Perfil → Eliminar mi cuenta.',
        },
      ],
    },
    {
      id: 'terms',
      title: 'Términos de Uso, Mayoría de Edad (+18) y Consumo Responsable',
      shortTitle: 'Términos (+18)',
      summary:
        'Reglas de uso de la aplicación, requisito estricto de mayoría de edad y normas de convivencia.',
      sections: [
        {
          heading: '1. Acceso exclusivo para mayores de 18 años',
          body: 'BeerDex está estrictamente reservada a personas mayores de 18 años (o la edad legal mínima para el consumo de alcohol en tu país si fuera superior).',
        },
        {
          heading: '2. Consumo responsable',
          body: 'BeerDex es una app lúdica de coleccionismo cervecero. No vende ni incentiva el consumo excesivo de alcohol. Recomendamos un consumo responsable y disponemos de cervezas 0,0 %.',
        },
        {
          heading: '3. Contenido de usuarios y marcas',
          body: 'Está prohibido subir contenido ilegal, ofensivo, de terceros sin permiso o con menores. Las marcas cerveceras figuran únicamente con fines catalográficos e informativos.',
        },
      ],
    },
    {
      id: 'security',
      title: 'Política de Seguridad, Antitrampas y Cookies',
      shortTitle: 'Seguridad',
      summary:
        'Medidas técnicas de seguridad, uso de cámara, sistema antitrampas, notificaciones push y cookies técnicas.',
      sections: [
        {
          heading: '1. Cámara y notificaciones',
          body: 'La cámara se usa solo para escanear códigos de barras y tomar la foto de tu cerveza. Las notificaciones push son opcionales y revocables en cualquier momento.',
        },
        {
          heading: '2. Sistema antitrampas y cookies técnicas',
          body: 'El escáner aplica tokens de un solo uso, validación de formato e integridad. Usamos únicamente cookies y almacenamiento técnico esencial (sesión segura HttpOnly y caché PWA offline), sin rastreadores publicitarios.',
        },
      ],
    },
  ],
};
