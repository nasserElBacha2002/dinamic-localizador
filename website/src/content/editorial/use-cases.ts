import type { EditorialPage } from "./types";

export const useCasePages = [
  {
    category: "casos-de-uso",
    slug: "control-de-personal-en-multiples-sucursales",
    title: "Control de personal en múltiples sucursales",
    heading: "Controlá la cobertura de personal en varias sucursales",
    description: "Organizá el control de cobertura por sede y franja horaria, incluso si algunas personas rotan entre sucursales durante la semana.",
    introduction: "El control multisucursal permite revisar cada sede con sus propios horarios, servicios y asignaciones. Con Dinamic Operations, una coordinación central puede ver qué quedó previsto en cada ubicación y consultar las asistencias por servicio.",
    problem: "Cuando una persona rota entre sucursales, un «presente» en una planilla general no informa en cuál se presentó. Los horarios de apertura y las necesidades de cobertura también pueden variar entre locales.",
    workflow: [
      "Registrá cada sucursal como una ubicación diferenciada y asociá los servicios que correspondan.",
      "Programá los turnos con los horarios locales y asigná al personal que trabaja en cada uno, incluidas las rotaciones.",
      "En los cambios de turno, revisá las llegadas por sede y coordiná con el referente local cuando falte confirmar una cobertura.",
    ],
    benefits: [
      "Identificás la sucursal a la que corresponde cada asignación y cada registro.",
      "Podés concentrar el seguimiento en las aperturas y cambios de turno que requieren intervención.",
    ],
    example: "Una cadena abre primero el local del centro y media hora después el del barrio. Una persona que alterna entre ambos está programada en el segundo. La coordinación usa la asignación del día para revisar su llegada en la sede correcta.",
    faq: [
      ["¿Cómo controlo a alguien que trabaja en dos sucursales?", "Consultá cada turno y su sede. Así podés verificar la asistencia de la persona en el servicio donde estaba prevista en cada franja."],
      ["¿Qué información conviene compartir con el referente de cada sucursal?", "Acordá el horario de cobertura, quién está previsto y a quién escalar una falta. La consulta en el sistema depende del perfil y los permisos asignados."],
    ],
    related: ["supervision-de-operaciones", "planificacion-de-turnos-y-servicios"],
  },
  {
    category: "casos-de-uso",
    slug: "coordinacion-de-equipos-en-terreno",
    title: "Coordinación de equipos en terreno",
    heading: "Coordiná equipos que cambian de destino durante el día",
    description: "Organizá servicios consecutivos en terreno, verificá llegadas por destino y distinguí un cambio de agenda de una demora operativa.",
    introduction: "Coordinar equipos en terreno implica convertir una agenda de visitas en un plan de servicios con responsables, lugares y horarios. Dinamic Operations ayuda a consultar esa programación y las llegadas registradas al llegar a cada destino.",
    problem: "El equipo puede confirmar la primera visita y retrasarse antes de la siguiente por un cambio de acceso o de agenda. Si la coordinación solo tiene la marca inicial del día, le cuesta saber qué servicio sigue pendiente.",
    workflow: [
      "Organizá cada destino como un servicio con su ubicación y horario. Dejá un margen de traslado al preparar la agenda.",
      "Pedile al equipo que haga la marca al llegar, según el canal y el procedimiento acordados para esa operación.",
      "Si se reprograma una visita, coordiná el cambio con quien gestiona la asignación y verificá el estado del siguiente servicio.",
    ],
    benefits: [
      "Las llegadas se interpretan por destino, incluso cuando un mismo equipo atiende varios clientes en un día.",
      "El coordinador puede comunicar cambios con referencia al servicio afectado y su horario.",
    ],
    example: "Una cuadrilla tiene dos destinos por la mañana. El segundo cliente pide mover su visita. La coordinación actualiza el plan con el responsable y comprueba luego la llegada de la cuadrilla para el nuevo horario.",
    faq: [
      ["¿Cómo separo un problema de traslado de una ausencia?", "Compará la agenda vigente con las marcas y consultá al responsable del equipo. Una visita pendiente puede corresponder a una demora o reprogramación."],
      ["¿Qué parte del recorrido puede consultar coordinación?", "Puede consultar los servicios programados y las asistencias registradas para cada uno. Definí el tiempo de traslado al armar la agenda."],
    ],
    related: ["control-de-asistencia-por-whatsapp", "gestion-de-servicios-de-mantenimiento"],
  },
  {
    category: "casos-de-uso",
    slug: "gestion-de-empresas-de-seguridad-privada",
    title: "Cobertura de puestos en seguridad privada",
    heading: "Coordiná puestos y relevos en empresas de seguridad privada",
    description: "Aplicá la planificación de servicios y el control de llegadas a puestos de vigilancia con horarios, relevos y responsables definidos.",
    introduction: "La cobertura operativa en seguridad privada requiere saber quién está previsto para el siguiente relevo y si registró su llegada. Dinamic Operations aplica la planificación de servicios y la asistencia a ese problema de dotación.",
    problem: "En un relevo de guardia importa la hora exacta del cambio. Si el reemplazo avisó a una sola persona o el puesto tiene varios accesos, la coordinación puede quedarse con información incompleta sobre la cobertura.",
    workflow: [
      "Identificá el puesto como servicio y registrá el lugar y los horarios de relevo.",
      "Asigná a las personas responsables de cada franja y acordá con la supervisión dónde se registra la llegada.",
      "Cuando se acerque el relevo, contrastá la llegada con el plan. Si hay una demora o una ausencia, seguí el protocolo de cobertura de la empresa.",
    ],
    benefits: [
      "El supervisor consulta quién debe tomar cada guardia y si hay una llegada registrada para ese relevo.",
      "La coordinación puede priorizar un puesto próximo a quedar descubierto y gestionar la asignación correspondiente.",
    ],
    example: "Una guardia de un predio cambia a las 22. Al revisar el puesto, la supervisora ve que el relevo todavía no registró su llegada. Confirma por el canal interno qué ocurrió y coordina cobertura con el responsable del turno.",
    faq: [
      ["¿Qué información conviene preparar para demostrar un relevo?", "Llevá un puesto, dos horarios de guardia, una asignación por turno y el procedimiento de llegada. Probá también una demora para ver cómo revisarla."],
      ["¿Qué cubre este flujo en una empresa de seguridad?", "Cubre programación de puestos, asignación, registro de llegada y revisión de cobertura. La empresa sigue sus procedimientos para rondas, novedades de seguridad y habilitaciones."],
    ],
    related: ["alertas-de-incidencias-operativas", "gestion-de-ausencias-y-reemplazos"],
  },
  {
    category: "casos-de-uso",
    slug: "gestion-de-servicios-de-mantenimiento",
    title: "Coordinación de servicios de mantenimiento",
    heading: "Programá visitas de mantenimiento y verificá las llegadas",
    description: "Programá visitas de mantenimiento por cliente y planta, asigná la cuadrilla y verificá cada llegada. Pedí una demo o probá gratis 15 días.",
    introduction: "Si tus técnicos visitan varias plantas de un mismo cliente, la pregunta de cada mañana es quién va, adónde y en qué ventana de acceso. Dinamic Operations te permite programar cada visita, asignar la cuadrilla y ver si la llegada se registró, sin reconstruirlo desde chats y planillas.",
    problem: "Un cliente puede tener varias plantas y ventanas de acceso que cambian según el día. Si la agenda solo dice «mantenimiento cliente norte», el técnico y la coordinación pueden interpretar direcciones u horarios distintos.",
    workflow: [
      "Prepará la visita con el cliente, la planta y la franja acordada. Confirmá el acceso real con el responsable del lugar.",
      "Asigná a la cuadrilla prevista y comunicá cómo debe registrar la llegada al sitio.",
      "Consultá el estado de asistencia en la operación. Gestioná el diagnóstico, los insumos y la aprobación del trabajo según el procedimiento técnico de tu empresa.",
    ],
    benefits: [
      "La coordinación puede ubicar una visita por planta y horario sin depender del nombre general del cliente.",
      "El registro de llegada permite detectar una visita pendiente y consultar al técnico antes de darla por iniciada.",
    ],
    example: "Dos plantas de un cliente tienen mantenimiento el mismo día. Un técnico debe ir a la planta sur durante su ventana de acceso. La coordinación consulta la llegada de esa visita por separado y mantiene el parte técnico en su proceso habitual.",
    maintenanceDetails: {
      coverage: [
        "Cubre: programación de visitas por cliente, planta y franja; asignación de equipos; registro de llegada por WhatsApp con ubicación; tablero con visitas pendientes y reasignación.",
        "No reemplaza tu sistema de órdenes de trabajo: el diagnóstico, los insumos, el parte técnico y la aprobación del trabajo siguen en el procedimiento de tu empresa.",
      ],
      contextualLinks: [
        ["/soluciones/planificacion-de-turnos-y-servicios/", "planificá las visitas con turnos y servicios"],
        ["/soluciones/gestion-de-ausencias-y-reemplazos/", "si falta un técnico, evaluá un reemplazo"],
      ],
    },
    faq: [
      ["¿Una llegada registrada demuestra que terminó el mantenimiento?", "La llegada acredita el registro de asistencia para la visita. El cierre técnico requiere la evidencia de trabajo acordada con el cliente."],
      ["¿Qué reviso si cambia la ventana de acceso a una planta?", "Coordiná el nuevo horario y actualizá la programación que usa el equipo. Confirmá que el técnico tenga la dirección y la asignación correctas."],
      ["¿Dinamic Operations reemplaza a mi sistema de órdenes de trabajo?", "No. Organiza quién visita cada planta, cuándo y si llegó. La orden de trabajo, el diagnóstico y la aprobación siguen en tu proceso."],
      ["¿Qué pasa si un técnico no registra la llegada?", "La visita queda como pendiente en el tablero y coordinación puede consultarlo antes de darla por iniciada."],
    ],
    related: ["coordinacion-de-equipos-en-terreno", "planificacion-de-turnos-y-servicios"],
  },
] as const satisfies readonly EditorialPage[];
