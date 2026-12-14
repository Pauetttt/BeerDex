export const CURRENT_LEGAL_VERSION = '2026-04-v1';
export const LEGAL_LAST_UPDATED = '2026-04-14';
export const LEGAL_OWNER = 'Equipo BeerDex';
export const LEGAL_CONTACT_EMAIL = 'beerdexoficial@gmail.com';
export const LEGAL_JURISDICTION = 'España / Unión Europea (RGPD y LOPDGDD)';

export interface LegalPolicySection {
  heading: string;
  body: string;
}

export interface LegalPolicyDocument {
  id: 'privacy' | 'terms' | 'security';
  title: string;
  shortTitle: string;
  summary: string;
  sections: LegalPolicySection[];
}

export const LEGAL_POLICIES: LegalPolicyDocument[] = [
  {
    id: 'privacy',
    title: 'Política de Privacidad y Protección de Datos',
    shortTitle: 'Privacidad',
    summary:
      'Cómo recogemos, utilizamos, almacenamos y protegemos tus datos personales conforme al RGPD y la LOPDGDD.',
    sections: [
      {
        heading: '1. Responsable del tratamiento',
        body: `El responsable del tratamiento de los datos recabados en BeerDex es ${LEGAL_OWNER} (contacto: ${LEGAL_CONTACT_EMAIL}). Marco aplicable: ${LEGAL_JURISDICTION}.`,
      },
      {
        heading: '2. Datos que recopilamos',
        body: 'Recopilamos tu dirección de correo electrónico, nombre de usuario, contraseña almacenada mediante hash seguro, fotografías de cervezas que decides subir, valoraciones, notas de cata, relaciones de amistad aceptadas, pertenencia a Tabernas y, si las activas voluntariamente, tus suscripciones Web Push.',
      },
      {
        heading: '3. Finalidad y base jurídica',
        body: 'Tratamos tus datos sobre la base de la ejecución del servicio que solicitas (gestión de tu colección, feed entre amigos aceptados, logros y Tabernas), cumplimiento legal (verificación de mayoría de edad +18 y registro de aceptación de políticas) y consentimiento explícito para notificaciones push.',
      },
      {
        heading: '4. Proveedores y encargados del tratamiento',
        body: 'Para prestar el servicio utilizamos infraestructura de terceros sujetos a garantías de seguridad: Neon (base de datos PostgreSQL), Vercel (alojamiento web y API), Backblaze B2 / Vercel Blob (almacenamiento de fotografías), Google Gemini / Cloudflare Workers AI (verificación visual en vivo del envase en el escáner; dicho fotograma de verificación no se publica ni se comparte con otros usuarios) y servicio de correo SMTP/transaccional para códigos de verificación y recuperación de cuenta.',
      },
      {
        heading: '5. Visibilidad social',
        body: 'Las fotografías, valoraciones y última cerveza registrada en el Feed de Amigos solo son visibles para los usuarios cuya solicitud de amistad hayas aceptado expresamente. Tu correo electrónico nunca se muestra públicamente.',
      },
      {
        heading: '6. Conservación y derechos',
        body: `Conservamos tus datos mientras mantengas activa tu cuenta. Puedes ejercer tus derechos de acceso, rectificación, limitación, portabilidad u oposición escribiendo a ${LEGAL_CONTACT_EMAIL}, o ejercer tu derecho de supresión de forma inmediata desde Perfil → Eliminar mi cuenta, lo que borra tu perfil, registros y fotos almacenadas.`,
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
        body: 'El uso de BeerDex está estrictamente reservado a personas mayores de 18 años (o la edad legal mínima para el consumo de bebidas alcohólicas en tu país de residencia si fuera superior). Al aceptar estas políticas declaras bajo tu responsabilidad que cumples este requisito.',
      },
      {
        heading: '2. Consumo responsable y naturaleza del servicio',
        body: 'BeerDex es una aplicación lúdica de registro y coleccionismo cervecero. No vende, promociona ni incentiva el consumo excesivo de alcohol. Recomendamos siempre un consumo responsable y disponemos de catálogo de variedades 0,0 % y sin alcohol. Nunca conduzcas bajo los efectos del alcohol.',
      },
      {
        heading: '3. Contenido subido por los usuarios',
        body: 'Eres responsable de las fotografías, notas de cata y mensajes en Tabernas que publiques. Está estrictamente prohibido subir contenido ilegal, violento, sexual, difamatorio, que vulnere derechos de terceros o imágenes de menores. Nos reservamos el derecho a retirar contenido o suspender cuentas que incumplan estas normas.',
      },
      {
        heading: '4. Propiedad intelectual y marcas comerciales',
        body: 'Las marcas, nombres comerciales y referencias de cervezas que figuran en el catálogo se emplean únicamente con fines informativos, identificativos y catalográficos, perteneciendo a sus respectivos titulares sin que exista afiliación ni patrocinio.',
      },
      {
        heading: '5. Modificaciones de las políticas',
        body: 'Si actualizamos sustancialmente estas políticas o la Política de Privacidad, incrementaremos la versión legal y solicitaremos tu nueva aceptación antes de continuar usando la aplicación.',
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
        heading: '1. Permisos del dispositivo (cámara y notificaciones)',
        body: 'El acceso a la cámara se solicita únicamente para leer códigos de barras y capturar la foto de recuerdo de tu cerveza. Las notificaciones push son completamente opcionales y puedes activarlas o revocarlas en cualquier momento desde tu Perfil o desde los ajustes de tu navegador/dispositivo.',
      },
      {
        heading: '2. Integridad y sistema antitrampas',
        body: 'Para preservar la equidad de los logros, retos y Tabernas, el escáner utiliza comprobaciones de integridad (tokens de un solo uso, validación de formato de imagen, deduplicación por huella criptográfica y verificación visual en vivo). Intentar falsificar escaneos de forma reiterada puede activar un bloqueo temporal de escaneo de 1 hora.',
      },
      {
        heading: '3. Seguridad de la cuenta',
        body: 'Las contraseñas se almacenan con hash criptográfico seguro, las sesiones web emplean cookies HttpOnly y todas las comunicaciones viajan cifradas mediante HTTPS. Es tu responsabilidad custodiar tus credenciales y cerrar sesión en dispositivos compartidos.',
      },
      {
        heading: '4. Cookies y almacenamiento local',
        body: 'BeerDex utiliza únicamente cookies y almacenamiento local estrictamente técnicos y esenciales (sesión segura beerdex_refresh y caché offline de la PWA para funcionamiento sin conexión). No utilizamos cookies publicitarias ni rastreadores de terceros con fines comerciales.',
      },
    ],
  },
];

export function isLegalAccepted(user: {
  acceptedLegalVersion?: string | null;
  isAdultConfirmed?: boolean | null;
}): boolean {
  return (
    user.acceptedLegalVersion === CURRENT_LEGAL_VERSION && Boolean(user.isAdultConfirmed)
  );
}

export function getLegalPoliciesPayload() {
  return {
    version: CURRENT_LEGAL_VERSION,
    lastUpdated: LEGAL_LAST_UPDATED,
    owner: LEGAL_OWNER,
    contactEmail: LEGAL_CONTACT_EMAIL,
    jurisdiction: LEGAL_JURISDICTION,
    policies: LEGAL_POLICIES,
  };
}
