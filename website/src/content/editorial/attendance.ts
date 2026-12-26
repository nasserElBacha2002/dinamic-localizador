import type { EditorialPage } from "./types";

const planningLinks = {
  parts: [
    "Mirá cómo se gestionan las ",
    ["/soluciones/gestion-de-ausencias-y-reemplazos/", "ausencias y reemplazos"],
    " y cómo ",
    ["/soluciones/planificacion-de-turnos-y-servicios/", "planificar los turnos"],
    ".",
  ],
} as const;

export const attendancePages = [
  {
    category: "soluciones",
    slug: "control-de-asistencia",
    title: "Control de asistencia y cobertura por servicio",
    heading: "Compará lo planificado con las llegadas y decidí cobertura",
    description:
      "Contrastá el personal previsto con las llegadas por servicio y turno. Detectá huecos de cobertura y pasá a la decisión de reemplazo sin reconstruir el parte.",
    introduction:
      "Controlar la asistencia no es sólo anotar quién llegó: es saber qué servicio quedó sin cubrir. Comparás el personal previsto con las llegadas registradas por servicio y turno y pasás directo a la decisión de cobertura.",
    introductionLinks: {
      parts: [
        "Controlar la asistencia no es sólo anotar quién llegó: es saber qué servicio quedó sin cubrir. Comparás el personal previsto con las llegadas registradas por servicio y turno y pasás directo a la decisión de cobertura. ",
        ...planningLinks.parts,
      ],
    },
    problem:
      "Una planilla con horas de entrada dice poco si la misma persona cubre distintos servicios durante la semana. El supervisor tiene que cruzar horarios, mensajes y cambios de último momento antes de decidir si falta una confirmación o si hay un puesto descubierto.",
    workflow: [
      "Partí de las operaciones planificadas y verificá quién está asignado al servicio que querés controlar.",
      "Consultá las llegadas registradas y las excepciones del turno. El flujo por WhatsApp es una vía de registro cuando está habilitado.",
      "Revisá las marcas pendientes o demoradas con el responsable del servicio. La validación y las correcciones corresponden a quienes tienen permisos.",
    ],
    benefits: [
      "Comparás lo previsto y lo registrado dentro del servicio, incluso cuando una persona rota entre ubicaciones.",
      "Podés distinguir una llegada registrada de una situación pendiente de revisión antes de cerrar el parte diario.",
    ],
    example:
      "Una supervisora revisa el turno de la mañana. Ve dos llegadas registradas y una marca pendiente en un servicio de tres personas. Consulta con el responsable del lugar, que confirma que la tercera persona tuvo un problema con el teléfono. Con esa información, el equipo puede revisar el caso sin asumir automáticamente una ausencia.",
    faq: [
      [
        "¿Qué reviso si una persona dice que llegó pero no veo la marca?",
        "Confirmá servicio, turno y canal de registro. Después revisá el resultado de la marca y consultá con el responsable antes de corregir el registro o tratarlo como una falta.",
      ],
      [
        "¿Puedo controlar un turno con personal de distintas sedes?",
        "Sí. Consultá las asignaciones y marcas de cada servicio. La ubicación y el horario permiten distinguir los registros aunque la vista operativa incluya varias sedes.",
      ],
    ],
    related: ["control-de-asistencia-por-whatsapp", "reportes-de-presentismo"],
  },
  {
    category: "soluciones",
    slug: "control-de-asistencia-por-whatsapp",
    title: "Asistencia por WhatsApp conectada al servicio",
    heading: "Asistencia por WhatsApp conectada con la planificación del servicio",
    description:
      "Registro de llegada por WhatsApp vinculado al servicio planificado. El supervisor compara lo previsto con cada marca y decide cobertura desde el tablero.",
    introduction:
      "El registro de llegada por WhatsApp sirve cuando se compara con lo que estaba planificado. Cada marca se asocia a un servicio, un horario y una ubicación, y si alguien no llega el tablero lo muestra para que decidas el reemplazo.",
    introductionLinks: {
      parts: [
        "El registro de llegada por WhatsApp sirve cuando se compara con lo que estaba planificado. Cada marca se asocia a un servicio, un horario y una ubicación, y si alguien no llega el tablero lo muestra para que decidas el reemplazo. ",
        ...planningLinks.parts,
      ],
    },
    problem:
      "Un mensaje informal de «ya llegué» obliga a alguien a buscarlo, asociarlo con un turno y copiar la hora al parte. Si hay varios grupos o edificios, también se puede perder la distinción entre un aviso a un compañero y una marca válida.",
    workflow: [
      "Prepará el servicio, la asignación y la ubicación que corresponden al turno, y habilitá el flujo de asistencia por WhatsApp para el equipo.",
      "La persona inicia el registro de llegada y comparte la ubicación cuando el flujo se la solicita. El sistema evalúa la marca con los datos del servicio.",
      "El supervisor consulta el resultado. Si el registro quedó incompleto, puede orientar al colaborador o derivar la revisión a quien corresponda.",
    ],
    benefits: [
      "El equipo usa WhatsApp para iniciar el registro, sin instalar una aplicación operativa adicional para ese flujo.",
      "El supervisor puede revisar la marca desde el servicio programado sin reconstruir la jornada a partir de un grupo de mensajes.",
    ],
    example:
      "Un colaborador envía el mensaje de llegada desde la recepción, pero cierra el chat antes de compartir la ubicación. Al revisar el turno, su supervisor todavía no ve una llegada válida. Le pide que complete el paso pendiente y verifica el resultado en el tablero.",
    faq: [
      [
        "¿Un mensaje ya cuenta como fichaje confirmado?",
        "El mensaje inicia el flujo. La persona tiene que completar los pasos solicitados y conviene verificar que la asistencia figure registrada para su turno.",
      ],
      [
        "¿Qué preparo antes de habilitar el fichaje para un equipo?",
        "Probá con una persona y un servicio de ejemplo. Verificá el horario, la ubicación del puesto y el procedimiento que se seguirá si alguien no puede completar el flujo.",
      ],
    ],
    related: ["validacion-de-asistencia-con-geolocalizacion", "coordinacion-de-equipos-en-terreno"],
  },
  {
    category: "soluciones",
    slug: "validacion-de-asistencia-con-geolocalizacion",
    title: "Geolocalización para validar llegadas en el servicio",
    heading: "Geolocalización para validar llegadas en el servicio planificado",
    description:
      "Compará la ubicación compartida con la geocerca del servicio asignado. Detectá marcas fuera del perímetro y decidí cobertura con el contexto del turno planificado.",
    introduction:
      "Validar la ubicación tiene sentido cuando la comparás con el servicio y el turno que estaban planificados. Cada llegada se interpreta junto con la geocerca del puesto, y si alguien no llegó o quedó fuera del perímetro el tablero lo muestra para decidir cobertura.",
    introductionLinks: {
      parts: [
        "Validar la ubicación tiene sentido cuando la comparás con el servicio y el turno que estaban planificados. Cada llegada se interpreta junto con la geocerca del puesto, y si alguien no llegó o quedó fuera del perímetro el tablero lo muestra para decidir cobertura. ",
        ...planningLinks.parts,
      ],
    },
    problem:
      "Dos clientes pueden estar sobre la misma cuadra o tener accesos por calles diferentes. Si el punto de referencia se carga sin probar el acceso real, una llegada legítima puede quedar fuera del área esperada.",
    workflow: [
      "Verificá el punto y el alcance de la zona configurada para el servicio, tomando como referencia el lugar donde el equipo efectivamente se presenta.",
      "Durante el registro de llegada, la persona comparte su ubicación. El sistema la contrasta con la geocerca correspondiente a la asignación.",
      "Si aparece una discrepancia, revisá el lugar, el horario y el contexto de la marca. Usá esa revisión para decidir si hay que corregir la configuración del servicio o activar cobertura.",
    ],
    benefits: [
      "Incorporás una comprobación del lugar al registro de llegada, además de la hora.",
      "Podés detectar cuándo un acceso, una ubicación configurada o una marca concreta requiere revisión operativa.",
    ],
    example:
      "Un predio tiene ingreso principal por avenida y acceso del personal por una calle lateral. En una prueba, el equipo registra la llegada desde la entrada lateral y la marca queda fuera de la geocerca. El responsable verifica ambos accesos y revisa el perímetro antes de incorporar al resto del turno.",
    faq: [
      [
        "¿Qué hago si una llegada válida queda fuera del perímetro?",
        "Revisá la asignación y el acceso que usó la persona. Si el problema se repite en el mismo punto, probá el registro en el lugar y revisá la configuración con un responsable autorizado.",
      ],
      [
        "¿Qué ubicación se usa para la validación?",
        "Se usa la ubicación que la persona comparte para ese registro. Esta comprobación está vinculada al momento de la llegada.",
      ],
    ],
    related: ["control-de-asistencia-por-whatsapp", "control-de-personal-en-multiples-sucursales"],
  },
  {
    category: "soluciones",
    slug: "reportes-de-presentismo",
    title: "Reportes de presentismo para cobertura operativa",
    heading: "Reportes de presentismo para detectar huecos de cobertura",
    description:
      "Resúmenes de asistencia por período y servicio para ver dónde faltó cobertura. Cruzá lo planificado con lo registrado antes de exportar el informe.",
    introduction:
      "Un reporte de presentismo sirve para cerrar un período sabiendo qué servicios quedaron con huecos de cobertura, no solo para contar llegadas. Cruzás lo planificado con lo registrado y volvés a las operaciones cuando un dato pide una decisión de reemplazo.",
    introductionLinks: {
      parts: [
        "Un reporte de presentismo sirve para cerrar un período sabiendo qué servicios quedaron con huecos de cobertura, no solo para contar llegadas. Cruzás lo planificado con lo registrado y volvés a las operaciones cuando un dato pide una decisión de reemplazo. ",
        ...planningLinks.parts,
      ],
    },
    problem:
      "Comparar dos semanas solo por la cantidad de faltas puede generar conclusiones erradas si cambió el número de servicios o si quedaron marcas sin revisar. Antes de compartir un informe, necesitás saber qué se planificó, qué se registró y qué sigue pendiente.",
    workflow: [
      "Definí el período y los servicios que querés revisar. Usá criterios comparables si analizás dos semanas o sedes.",
      "Consultá las estadísticas de asistencia, excepciones e incidencias y volvé a las operaciones cuando un dato necesite contexto.",
      "Si el informe se comparte fuera del tablero, verificá los filtros y pedí la exportación a un perfil con el permiso correspondiente.",
    ],
    benefits: [
      "Podés enfocar la revisión en los servicios o períodos con más excepciones.",
      "Una exportación autorizada deja al equipo trabajar con el mismo recorte de información en el cierre semanal.",
    ],
    example:
      "Al cierre de la semana, una coordinadora observa varias excepciones en un servicio nocturno. Revisa las jornadas y encuentra marcas que todavía requieren validación. El equipo resuelve esos casos antes de usar el resumen en su reunión.",
    faq: [
      [
        "¿Una marca pendiente equivale a una falta confirmada?",
        "Conviene revisar el detalle del caso. Una marca pendiente puede requerir que un responsable verifique el registro con lo ocurrido en el turno.",
      ],
      [
        "¿Qué permiso necesita la persona que exporta?",
        "La consulta y la exportación son acciones distintas. La exportación requiere un perfil con el permiso específico habilitado.",
      ],
    ],
    related: ["control-de-asistencia", "como-reducir-el-ausentismo-laboral"],
  },
] as const satisfies readonly EditorialPage[];