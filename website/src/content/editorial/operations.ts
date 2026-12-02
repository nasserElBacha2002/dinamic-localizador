import type { EditorialPage } from "./types";

export const operationsPages = [
  {
    category: "soluciones",
    slug: "gestion-de-ausencias-y-reemplazos",
    title: "Gestión de ausencias y reemplazos",
    heading: "Gestioná ausencias y cubrí servicios con reemplazos",
    description: "Identificá qué servicio queda afectado por una ausencia, evaluá alternativas de cobertura y confirmá el reemplazo con el responsable.",
    introduction: "Gestionar una ausencia implica decidir quién cubre el servicio y desde cuándo. Dinamic Operations permite consultar el impacto en las operaciones planificadas y revisar alternativas antes de confirmar un cambio de asignación.",
    problem: "Una ausencia avisada por teléfono puede quedar resuelta para quien atendió el mensaje, mientras el resto del equipo sigue mirando la asignación anterior. Si el colaborador cubría más de un turno, hay que revisar cuáles quedaron afectados.",
    workflow: [
      "Revisá qué servicio, sede y horario quedan afectados por la ausencia.",
      "Consultá las alternativas de personal o equipos disponibles en el flujo correspondiente. Contrastá el horario y las condiciones del puesto antes de elegir.",
      "Pedile al responsable con permisos que confirme el cambio de asignación y comunicale al reemplazo dónde y cuándo presentarse.",
    ],
    benefits: [
      "Priorizás la cobertura según el impacto en el servicio que debe empezar o continuar.",
      "La planificación refleja a quién se asignó la cobertura una vez confirmado el cambio.",
    ],
    example: "Una operaria avisa por la mañana que faltará al turno de la tarde. La coordinadora comprueba cuál de sus servicios coincide con la ausencia, revisa dos alternativas y confirma a quien puede cubrir el horario completo.",
    faq: [
      ["¿Una alternativa sugerida ya queda asignada?", "La sugerencia sirve para evaluar opciones. Quien tenga permisos de gestión tiene que confirmar la asignación."],
      ["¿Qué reviso si la persona ausente cubría varios turnos?", "Consultá las operaciones que coinciden con el período de ausencia. Puede hacer falta una decisión de cobertura para cada servicio afectado."],
    ],
    related: ["asignacion-de-personal", "alertas-de-incidencias-operativas"],
  },
  {
    category: "soluciones",
    slug: "supervision-de-operaciones",
    title: "Supervisión de operaciones y servicios",
    heading: "Supervisá las operaciones del día desde un tablero",
    description: "Organizá la revisión diaria de servicios, llegadas y cobertura. Priorizá dónde intervenir según el estado del turno y los permisos del equipo.",
    introduction: "La supervisión operativa empieza al comparar el plan del día con el estado de los servicios. En el tablero de Dinamic Operations, los perfiles autorizados pueden consultar operaciones, asistencia e incidencias para decidir dónde intervenir primero.",
    problem: "Cuando el supervisor pide novedades sede por sede, recibe información a ritmos distintos. Puede dedicar la primera hora a confirmar servicios normales y enterarse tarde de un turno con cobertura incompleta.",
    workflow: [
      "Al inicio de la jornada, revisá qué operaciones arrancan primero y qué equipos tienen asignados.",
      "Durante los cambios de turno, consultá la asistencia por servicio y las incidencias que aparecen según la configuración.",
      "Priorizá por hora de inicio e impacto. Usá los permisos de cada perfil para separar consulta, validación y gestión de cambios.",
    ],
    benefits: [
      "El responsable tiene un punto de partida común para revisar varias operaciones sin pedir el estado de todas por separado.",
      "Los supervisores pueden ordenar el seguimiento con información del servicio y del turno que requiere una decisión.",
    ],
    example: "A las siete, la supervisora ve un servicio iniciado y otro con una confirmación pendiente. Como ambos tienen horarios y equipos distintos, puede contactar primero al responsable del servicio que está por abrir y luego revisar el resto de la jornada.",
    faq: [
      ["¿Qué conviene revisar primero al abrir el tablero?", "Empezá por los servicios próximos a iniciar o ya iniciados con cobertura incompleta. Ordená el resto por horario e impacto operativo."],
      ["¿Un perfil de consulta puede modificar asignaciones?", "Las acciones dependen de los permisos. Un perfil de solo lectura consulta información. Para validar o reasignar necesitás el permiso correspondiente."],
    ],
    related: ["alertas-de-incidencias-operativas", "control-de-personal-en-multiples-sucursales"],
  },
  {
    category: "soluciones",
    slug: "planificacion-de-turnos-y-servicios",
    title: "Planificación de turnos y servicios",
    heading: "Planificá turnos según el servicio y la sede",
    description: "Organizá horarios y lugares de servicio antes de asignar personal. Usá la planificación como referencia para revisar las llegadas del día.",
    introduction: "Planificar turnos consiste en definir dónde, cuándo y con qué cobertura debe prestarse un servicio. Dinamic Operations vincula esa programación con las operaciones y asignaciones que el equipo usa durante la jornada.",
    problem: "Una grilla semanal puede decir quién trabaja el lunes y omitir que el cliente cambió la hora de apertura de una sede. Con el horario en una planilla y el lugar en un chat, el turno que entiende cada persona puede ser distinto.",
    workflow: [
      "Definí el cliente, la ubicación y el servicio que vas a programar. Confirmá con el responsable del sitio los horarios que se aplican.",
      "Cargá los turnos previstos y revisá cuántas personas hay que asignar a cada servicio. Tratá por separado los horarios que cambian según el día.",
      "Antes de comenzar, verificá que las asignaciones coincidan con lo comunicado al equipo. Esa programación será la referencia al revisar las llegadas.",
    ],
    benefits: [
      "Un mismo servicio puede consultarse con su ubicación y el horario previsto.",
      "El supervisor puede interpretar una marca de asistencia con el plan vigente para ese turno.",
    ],
    example: "Una sede recibe personal de lunes a viernes a las ocho, pero el jueves requiere un ingreso más temprano. La coordinadora revisa ese horario antes de asignar el equipo y evita que el jueves se lea como un turno idéntico al resto de la semana.",
    faq: [
      ["¿Qué conviene cargar primero al agregar una sede?", "Definí el cliente, el lugar y el servicio. Después cargá los horarios y asignaciones que corresponden a esa sede."],
      ["¿Planificar un turno confirma que alguien lo cubre?", "La planificación registra cuándo se presta el servicio. Revisá además quién quedó asignado y, durante la jornada, quién registró asistencia."],
    ],
    related: ["asignacion-de-personal", "supervision-de-operaciones"],
  },
  {
    category: "soluciones",
    slug: "alertas-de-incidencias-operativas",
    title: "Alertas de incidencias operativas",
    heading: "Detectá incidencias antes de cerrar el turno",
    description: "Revisá alertas operativas por ausencias, demoras o confirmaciones pendientes. Ajustá el seguimiento a las tolerancias y al impacto del servicio.",
    introduction: "Una alerta operativa señala un desvío que necesita revisión. Las incidencias visibles en Dinamic Operations dependen de la situación del servicio y de la configuración de la empresa, incluidas las tolerancias aplicables.",
    problem: "Una confirmación pendiente en un servicio que empieza ahora puede ser más urgente que una demora ya explicada. Si el equipo trata todas las novedades igual, las más importantes se pierden en la cola.",
    workflow: [
      "Revisá las tolerancias y criterios configurados para interpretar avisos de demora, ausencia o falta de confirmación.",
      "Abrí el servicio asociado a la incidencia y contrastá horario, asignación y registro de asistencia.",
      "Definí la acción con el responsable: confirmar qué pasó, revisar la marca o iniciar una búsqueda de cobertura.",
    ],
    benefits: [
      "Relacionás cada incidencia con el servicio y el momento donde se detectó.",
      "El equipo distingue avisos que requieren intervención inmediata de casos que pueden revisarse durante el cierre.",
    ],
    example: "Un puesto está por abrir y su colaborador todavía no registró llegada. La supervisora ve la incidencia, verifica la tolerancia aplicada y consulta al responsable antes de decidir si necesita buscar cobertura.",
    faq: [
      ["¿Qué diferencia hay entre una incidencia y una ausencia confirmada?", "La incidencia es una señal para investigar. El equipo debe revisar el contexto y confirmar qué ocurrió antes de actuar sobre una ausencia."],
      ["¿Todas las operaciones usan el mismo margen para considerar una demora?", "Interpretá cada caso con las tolerancias configuradas que le correspondan. Si los servicios tienen exigencias distintas, verificá esas reglas con el responsable de operación."],
    ],
    related: ["supervision-de-operaciones", "gestion-de-ausencias-y-reemplazos"],
  },
  {
    category: "soluciones",
    slug: "asignacion-de-personal",
    title: "Asignación de personal por servicio",
    heading: "Asigná personal a cada servicio y horario",
    description: "Definí quién cubre cada servicio, revisá la disponibilidad antes de confirmar y mantené las asignaciones alineadas con el turno programado.",
    introduction: "Asignar personal es definir quién ocupa un puesto o integra el equipo previsto para un servicio. Dinamic Operations permite consultar equipos y asignaciones vinculados con una operación, con cambios a cargo de los perfiles autorizados.",
    problem: "Tener un turno cargado ayuda a saber cuándo se presta el servicio, pero la cobertura se define recién cuando el equipo confirma quién se hará cargo. Si dos coordinadores comparten personal, deben considerar el resto de la programación antes de asignar.",
    workflow: [
      "Abrí el servicio planificado y revisá la franja horaria y la cobertura que necesita.",
      "Revisá las asignaciones existentes y confirmá que la persona o el equipo pueda cubrir el horario y llegar al lugar.",
      "Registrá la asignación con un perfil habilitado y comprobá que figure en la operación antes de comunicarla.",
    ],
    benefits: [
      "La operación muestra quién está previsto para cubrirla y da contexto a las marcas que lleguen después.",
      "Quienes coordinan equipos tienen una referencia común para consultar la cobertura antes del turno.",
    ],
    example: "Dos servicios empiezan a las ocho y comparten personal de refuerzo. Antes de confirmar, la coordinadora revisa qué operación ya tiene dotación y asigna a la persona disponible al servicio que todavía necesita cubrir un puesto.",
    faq: [
      ["¿Cuándo conviene revisar la asignación antes del turno?", "Revisala cuando se arma la programación y cuando cambia un horario, una ubicación o la disponibilidad de una persona."],
      ["¿Qué compruebo antes de asignar un refuerzo?", "Revisá el horario, las otras asignaciones de la persona y los requisitos del servicio con su responsable. Luego confirmá el cambio en la operación."],
    ],
    related: ["planificacion-de-turnos-y-servicios", "gestion-de-ausencias-y-reemplazos"],
  },
] as const satisfies readonly EditorialPage[];
