export const PRIVACY_POLICY_SEO = {
  title: "Política de privacidad | Dinamic Operations",
  description:
    "Cómo Dinamic Operations usa los datos del sitio y de la aplicación: responsable, finalidad, medición con consentimiento y tus derechos (Ley 25.326).",
  canonicalUrl: "https://dinamicoperations.com/privacidad/",
  pathname: "/privacidad/",
} as const;

/** Garantía de cesión/uso comercial compartida (sitio web y LinkedIn). */
export const PRIVACY_COMMERCIAL_DATA_GUARANTEE =
  "No vendemos tus datos personales, no los cedemos a terceros con fines comerciales y no los utilizamos para enviarte publicidad sin tu consentimiento." as const;

export const PRIVACY_POLICY = {
  heading: "Política de Privacidad — Dinamic Operations",
  updated: "Última actualización: 9 de diciembre de 2026",
  sections: [
    {
      title: "1. Responsable",
      body: "El responsable de los datos es Nasser El Bacha, CUIT 20-44159827-1, con domicilio en Formosa 456, Argentina. Para cualquier consulta sobre datos personales podés escribir a info@dinamicoperations.com.",
    },
    {
      title: "2. Qué datos recolectamos",
      body: "Dinamic Operations recibe datos personales cuando completás el formulario de contacto de dinamicoperations.com o un formulario de generación de contactos de LinkedIn Ads. Formulario del sitio: nombre y apellido, empresa, email laboral y cantidad de empleados; de forma opcional, teléfono o WhatsApp y una descripción de tus servicios o ubicaciones. Formularios de LinkedIn Ads: nombre, apellido y email laboral. Además, nuestro servidor registra datos técnicos como dirección IP, fecha, URL visitada y navegador.",
    },
    {
      title: "3. Para qué los usamos",
      body: "Usamos tus datos exclusivamente para responder consultas, brindar información sobre Dinamic Operations, coordinar demostraciones y realizar el seguimiento comercial relacionado con la solicitud recibida, tanto si llega por el sitio como por LinkedIn. No te suscribimos automáticamente a newsletters ni autorizamos campañas comerciales ajenas a tu consulta. " +
        PRIVACY_COMMERCIAL_DATA_GUARANTEE +
        " Los datos técnicos del sitio se usan por seguridad y para prevenir spam. También usamos datos de navegación para saber cuántas personas visitan el sitio, desde qué búsquedas o anuncios llegan y cuántas solicitan una demo; con cookies, solo si las aceptás. En la aplicación medimos de la misma forma las visitas y el alta exitosa de la prueba gratuita.",
    },
    {
      title: "4. Dónde se guardan y quién accede",
      body: "Formulario del sitio: tu solicitud llega como un correo a nuestra casilla comercial, alojada en Hostinger (servidores en la Unión Europea), y se reenvía a una casilla interna del responsable. No la cargamos en bases de datos de contactos, planillas ni CRM. Solo accede Nasser El Bacha, responsable de Dinamic Operations. Formularios de LinkedIn: los datos se envían a través de LinkedIn; los consultamos y gestionamos únicamente desde el panel de gestión de leads de la plataforma. No los reenviamos automáticamente al correo de Hostinger, no los exportamos a archivos y no los cargamos en CRM, planillas u otros sistemas. Solo accede Nasser El Bacha, responsable de Dinamic Operations, dentro de ese panel. El sitio está alojado en un servidor de Haulmer (ZAM Ltda.) en Chile.",
    },
    {
      title: "5. Proveedores",
      body: "Haulmer (ZAM Ltda., Chile) para el hosting; Hostinger para correo y DNS (UE); Let's Encrypt para el certificado HTTPS (EE. UU.); Google LLC (EE. UU.) a través de Google Analytics y Google Ads; y LinkedIn Corporation (EE. UU.) a través del Insight Tag en dinamicoperations.com para medir visitas y conversiones del sitio. Cada uno trata los datos según su propia política de privacidad.",
    },
    {
      title: "6. Cookies y medición",
      body: "Usamos Google Analytics 4 y la etiqueta de conversiones de Google Ads de Dinamic Operations en dinamicoperations.com, con el modo de consentimiento de Google, y el Insight Tag de LinkedIn en el mismo sitio. El Insight Tag no se carga ni registra medición hasta que aceptás las cookies de medición; si rechazás o revocás el consentimiento, dejamos de cargarlo y borramos en nuestro dominio las cookies de medición que podamos alcanzar desde el navegador (las que LinkedIn deposite en sus propios dominios quedan sujetas a sus políticas). La aplicación en app.dinamicoperations.com usa Google Analytics 4 con ese mismo modo de consentimiento para medir las visitas y el alta exitosa de la prueba gratuita, y no carga la etiqueta de Google Ads ni herramientas de LinkedIn. Mientras no aceptes las cookies de medición en el sitio, ya sea porque no elegiste o porque rechazaste, Google y LinkedIn no guardan ni leen cookies de medición en tu navegador desde nuestras páginas; Google puede recibir avisos sin cookies, por ejemplo que se vio una página o que se envió una solicitud de demo, junto con datos técnicos como el tipo de navegador, la hora y la dirección IP de conexión. Google usa esos avisos de forma agregada para estimar resultados. Si aceptás en el sitio, Google puede guardar cookies como _ga y _ga_* y _gcl_*, y LinkedIn puede cargar su script desde snap.licdn.com y guardar cookies de medición (por ejemplo con prefijo li_) para atribuir visitas y conversiones como una solicitud de demo aceptada. En ningún caso les enviamos tu nombre, email, teléfono, empresa, identificadores de la cuenta ni ningún otro dato que cargues en un formulario. La elección se guarda por separado en el sitio y en la aplicación: podés cambiarla desde «Preferencias de cookies», al pie del sitio o en la aplicación.",
    },
    {
      title: "7. Cuánto tiempo los guardamos",
      body: "Las consultas que no avanzan comercialmente —del sitio o gestionadas por Dinamic Operations en el panel de LinkedIn— se eliminan a los 12 meses. Si te convertís en cliente, conservamos tus datos mientras dure la relación comercial. Las IP usadas contra el spam se borran en minutos y los registros de acceso al sitio se borran a los 14 días. LinkedIn puede conservar datos según sus propias políticas en la plataforma; eso queda fuera del control de Dinamic Operations y no lo garantizamos nosotros.",
    },
    {
      title: "8. Tus derechos",
      body: "Podés pedir acceso, rectificación, actualización o supresión de tus datos —incluidos los obtenidos mediante formularios de LinkedIn Ads— escribiendo a info@dinamicoperations.com. Para proteger tu información, respondemos solo al mismo email desde el que se hace la solicitud. Respondemos dentro de los 10 días corridos (acceso) y 5 días hábiles (rectificación o supresión), según la Ley 25.326. La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control de la Ley 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.",
    },
    {
      title: "9. Cambios",
      body: "Si modificamos esta política, vamos a publicar la nueva versión en esta página con su fecha de actualización.",
    },
  ],
} as const;

export const DEMO_FORM_PRIVACY_NOTICE =
  "Al enviar el formulario aceptás que usemos tus datos para contactarte por la demo. Más info en nuestra Política de privacidad.";