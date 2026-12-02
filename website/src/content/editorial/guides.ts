import type { EditorialPage } from "./types";

export const guidePages = [
  {
    category: "recursos",
    slug: "beneficios-de-digitalizar-la-gestion-operativa",
    title: "Beneficios de digitalizar la gestión operativa",
    heading: "Qué cambia al digitalizar la gestión operativa",
    description: "Evaluá qué aporta reunir servicios, asignaciones y asistencia en un mismo flujo. Usá un piloto acotado para medir el cambio con tus datos.",
    introduction: "Digitalizar la gestión operativa permite consultar en conjunto el plan del servicio, su cobertura y los registros de la jornada. El primer beneficio se puede evaluar con una pregunta concreta: cuánto trabajo le cuesta hoy a un supervisor reconstruir el estado de un turno.",
    problem: "Cuando el horario está en una planilla, la asignación en otro archivo y la llegada en un chat, cualquier cambio exige corregir varias fuentes. La primera decisión del proyecto es elegir qué información hace falta para resolver el día.",
    workflow: [
      "Elegí un servicio representativo y anotá cómo cambia una asignación, cómo se registra una llegada y quién verifica una incidencia.",
      "Probá con ese servicio la planificación, las asignaciones y la asistencia en Dinamic Operations. Acordá quién mantiene actualizada cada parte.",
      "Compará ambos procesos con tus propios datos: pasos de conciliación, registros que se vuelven a cargar y tiempo hasta conocer que falta cobertura.",
    ],
    benefits: [
      "El turno, las personas asignadas y la asistencia tienen una referencia común.",
      "La operación piloto permite descubrir datos incompletos y definir responsables antes de extender el cambio a otras sedes.",
    ],
    example: "Una empresa elige un servicio con dos relevos diarios. Durante la prueba, el referente anota cuándo necesita consultar otra fuente para entender cada incidencia. Al final, revisa qué información quedó disponible en el sistema y cuál sigue requiriendo un paso manual.",
    faq: [
      ["¿Por dónde conviene empezar si usamos varias planillas?", "Elegí un flujo donde el equipo ya conozca los pasos y las personas responsables. Probalo de punta a punta con un servicio antes de sumar otras operaciones."],
      ["¿Cómo evalúo el resultado de un piloto?", "Definí antes qué medir. Podés comparar registros corregidos, fuentes consultadas para revisar un turno y tiempo que tarda el supervisor en detectar un problema de cobertura."],
    ],
    related: ["supervision-de-operaciones", "reportes-de-presentismo"],
  },
  {
    category: "recursos",
    slug: "como-reducir-el-ausentismo-laboral",
    title: "Cómo reducir el ausentismo laboral",
    heading: "Cómo medir y abordar el ausentismo laboral",
    description: "Armá un diagnóstico con turnos previstos y ausencias confirmadas. Separá errores de fichaje, causas recurrentes y acciones de cobertura.",
    introduction: "Para abordar el ausentismo, primero distinguí las ausencias confirmadas de las marcas pendientes y las llegadas tardías. Medí con un criterio estable, buscá patrones y evaluá con el equipo qué acciones pueden mejorar la situación. El control de asistencia aporta evidencia para ese diagnóstico.",
    problem: "Un mes con más turnos puede tener más faltas aun si la proporción se mantuvo. También puede parecer que hay una subida cuando el equipo recién empezó a registrar casos que antes no quedaban documentados.",
    workflow: [
      "Definí qué tipos de ausencia incluye el indicador y qué universo de turnos vas a usar. Revisá con el responsable los casos pendientes antes de contarlos.",
      "Consultá los registros y reportes de asistencia y compará períodos equivalentes. Buscá concentraciones por servicio, horario o día de la semana.",
      "Conversá con los responsables sobre las causas posibles y elegí acciones observables, como aclarar cómo avisar una falta o revisar turnos difíciles de cubrir. Volvé a medir con el mismo criterio.",
    ],
    benefits: [
      "Separás problemas del registro de asistencia de patrones que necesitan una decisión de gestión.",
      "Podés comparar períodos con una base consistente y evaluar por separado el impacto de la ausencia en la cobertura.",
    ],
    example: "Un equipo detecta que varias faltas aparentes coinciden con un cambio de horario. Al revisar los turnos, encuentra marcas pendientes y ausencias confirmadas. Corrige la programación donde correspondía y acuerda con supervisión cómo registrar y revisar esos casos el mes siguiente.",
    faq: [
      ["¿Con qué fórmula simple puedo empezar?", "Si la unidad es el turno, dividí los turnos con ausencia confirmada por los turnos previstos del período y multiplicá por cien. Documentá qué casos incluís y usá el mismo criterio en cada comparación."],
      ["¿Cubrir una ausencia reduce la tasa de ausentismo?", "El reemplazo recupera cobertura del servicio. La ausencia original sigue contando si cumple el criterio del indicador. Medí cobertura y ausentismo por separado."],
    ],
    related: ["reportes-de-presentismo", "gestion-de-ausencias-y-reemplazos"],
  },
] as const satisfies readonly EditorialPage[];
